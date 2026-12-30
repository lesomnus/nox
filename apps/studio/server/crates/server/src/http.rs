//! The HTTP and WebSocket surface, and the checks made before a request reaches the core.

use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::Bytes;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{
    DefaultBodyLimit, FromRequest, FromRequestParts, Request, State, WebSocketUpgrade,
};
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use sha2::{Digest, Sha256};
use tokio::net::TcpListener;
use tokio::sync::broadcast::error::RecvError;

use crate::error::{Code, Failure};
use crate::protocol::Reply;
use crate::studio::{Principal, Studio};

pub const PROTOCOL: &str = "nox-studio.v1";
const SESSION: HeaderName = HeaderName::from_static("x-nox-session");
/// A 2 MiB source, JSON-escaped, plus the envelope.
const BODY_LIMIT: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct Access {
    pub token: String,
    pub agent_token: String,
    /// Exact `Origin` values that may use the server from a browser.
    pub origins: Vec<String>,
    /// Exact `Host` values, with port.
    pub hosts: Vec<String>,
}

impl Access {
    fn principal(&self, headers: &HeaderMap) -> Option<Principal> {
        let bearer = headers
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "));
        let given = bearer.or_else(|| offered(headers, "token."))?;
        // Comparing digests keeps the comparison time independent of the token.
        let given = Sha256::digest(given);
        if given == Sha256::digest(&self.token) {
            Some(Principal::User)
        } else if given == Sha256::digest(&self.agent_token) {
            Some(Principal::Agent)
        } else {
            None
        }
    }
}

/// Browsers cannot set headers on a WebSocket, so credentials travel as offered subprotocols.
fn offered<'a>(headers: &'a HeaderMap, prefix: &str) -> Option<&'a str> {
    headers
        .get_all(header::SEC_WEBSOCKET_PROTOCOL)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .find_map(|v| v.trim().strip_prefix(prefix))
}

#[derive(Clone)]
struct App {
    studio: Arc<Studio>,
    access: Arc<Access>,
}

pub fn router(studio: Arc<Studio>, access: Access) -> Router {
    let app = App {
        studio,
        access: Arc::new(access),
    };
    Router::new()
        .route("/v1/rpc", post(rpc))
        .route("/v1/events", get(events))
        .route("/v1/health", get(health))
        .layer(DefaultBodyLimit::max(BODY_LIMIT))
        .layer(middleware::from_fn_with_state(app.clone(), admit))
        .with_state(app)
}

/// Serves until `stop` resolves. Refuses to listen on anything but loopback.
pub async fn serve(
    listener: TcpListener,
    studio: Arc<Studio>,
    access: Access,
    stop: impl Future<Output = ()> + Send + 'static,
) -> std::io::Result<()> {
    if !listener.local_addr()?.ip().is_loopback() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "the edit server only listens on a loopback address",
        ));
    }
    axum::serve(listener, router(studio, access))
        .with_graceful_shutdown(stop)
        .await
}

fn refuse(code: Code, message: &str) -> Response {
    respond(Reply {
        ok: false,
        request_id: None,
        epoch: String::new(),
        seq: 0,
        result: None,
        error: Some(Failure::new(code, message)),
    })
}

fn respond(reply: Reply) -> Response {
    let status = reply
        .error
        .as_ref()
        .map_or(StatusCode::OK, |e| e.code.status());
    (status, axum::Json(reply)).into_response()
}

/// Checks Host and Origin, answers preflights, then checks the run token.
async fn admit(State(app): State<App>, request: Request, next: Next) -> Response {
    let headers = request.headers();
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    if !host.is_some_and(|h| app.access.hosts.iter().any(|a| a.eq_ignore_ascii_case(h))) {
        return refuse(Code::ForbiddenHost, "This Host is not allowed.");
    }
    let origin = headers.get(header::ORIGIN).cloned();
    if let Some(origin) = &origin
        && !app
            .access
            .origins
            .iter()
            .any(|a| a.as_bytes() == origin.as_bytes())
    {
        return refuse(Code::ForbiddenOrigin, "This Origin is not allowed.");
    }
    let mut response = if request.method() == Method::OPTIONS && origin.is_some() {
        (
            StatusCode::NO_CONTENT,
            [
                (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST"),
                (
                    header::ACCESS_CONTROL_ALLOW_HEADERS,
                    "authorization, content-type, x-nox-session",
                ),
                (header::ACCESS_CONTROL_MAX_AGE, "600"),
            ],
        )
            .into_response()
    } else if request.uri().path() != "/v1/health" && app.access.principal(headers).is_none() {
        refuse(Code::Unauthorized, "A valid run token is required.")
    } else {
        next.run(request).await
    };
    let headers = response.headers_mut();
    headers.insert(header::VARY, HeaderValue::from_static("origin"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Some(origin) = origin {
        headers.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    }
    response
}

async fn health() -> Response {
    axum::Json(serde_json::json!({
        "name": "nox-studio-server",
        "protocol": PROTOCOL,
    }))
    .into_response()
}

async fn rpc(State(app): State<App>, request: Request) -> Response {
    let headers = request.headers().clone();
    let json = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.split(';').next().unwrap_or_default().trim() == "application/json");
    if !json {
        return refuse(
            Code::InvalidRequest,
            "Content-Type must be application/json.",
        );
    }
    let body = match Bytes::from_request(request, &()).await {
        Ok(body) => body,
        Err(e) if e.status() == StatusCode::PAYLOAD_TOO_LARGE => {
            return refuse(Code::PayloadTooLarge, "The request is larger than 5 MiB.");
        }
        Err(_) => return refuse(Code::InvalidRequest, "The request body is incomplete."),
    };
    let Some(principal) = app.access.principal(&headers) else {
        return refuse(Code::Unauthorized, "A valid run token is required.");
    };
    // Runs to completion even if the client goes away; a retry then gets the stored answer.
    let work = tokio::task::spawn_blocking(move || {
        let key = headers.get(SESSION).and_then(|v| v.to_str().ok());
        app.studio.handle(principal, key, &body)
    });
    match work.await {
        Ok(reply) => respond(reply),
        Err(_) => refuse(Code::Internal, "The request failed unexpectedly."),
    }
}

async fn events(State(app): State<App>, request: Request) -> Response {
    let (mut parts, _) = request.into_parts();
    let upgrade = match WebSocketUpgrade::from_request_parts(&mut parts, &()).await {
        Ok(upgrade) => upgrade,
        Err(_) => return refuse(Code::InvalidRequest, "Connect with a WebSocket."),
    };
    let headers = &parts.headers;
    let Some(principal) = app.access.principal(headers) else {
        return refuse(Code::Unauthorized, "A valid run token is required.");
    };
    let key = headers
        .get(SESSION)
        .and_then(|v| v.to_str().ok())
        .or_else(|| offered(headers, "session."))
        .unwrap_or_default()
        .to_owned();
    // Refuse before the upgrade so that the client sees the reason as an ordinary response.
    let studio = app.studio.clone();
    let checked = tokio::task::spawn_blocking(move || studio.check(principal, &key).map(|()| key));
    match checked.await {
        Ok(Ok(key)) => upgrade
            .protocols([PROTOCOL])
            .on_upgrade(move |socket| stream(socket, app.studio, principal, key)),
        Ok(Err(failure)) => refuse(failure.code, &failure.message),
        Err(_) => refuse(Code::Internal, "The request failed unexpectedly."),
    }
}

const PING_EVERY: Duration = Duration::from_secs(15);

async fn stream(mut socket: WebSocket, studio: Arc<Studio>, principal: Principal, key: String) {
    let shared = studio.clone();
    let subscribed = tokio::task::spawn_blocking(move || shared.subscribe(principal, &key)).await;
    let Ok(Ok((session, snapshot, mut events))) = subscribed else {
        return;
    };
    let mut next = Some(snapshot);
    let mut ping = tokio::time::interval(PING_EVERY);
    let mut answered = true;
    loop {
        if let Some(message) = next.take()
            && socket
                .send(Message::Text((&*message).into()))
                .await
                .is_err()
        {
            break;
        }
        tokio::select! {
            event = events.recv() => match event {
                Ok(message) => next = Some(message),
                Err(RecvError::Lagged(_)) => {
                    let shared = studio.clone();
                    let Ok((snapshot, receiver)) =
                        tokio::task::spawn_blocking(move || shared.resubscribe()).await
                    else {
                        break;
                    };
                    next = Some(snapshot);
                    events = receiver;
                }
                Err(RecvError::Closed) => break,
            },
            message = socket.recv() => match message {
                // Clients send requests over HTTP. Anything but control frames is ignored.
                Some(Ok(Message::Close(_)) | Err(_)) | None => break,
                Some(Ok(_)) => answered = true,
            },
            _ = ping.tick() => {
                // A peer that vanished without closing must not keep its session alive.
                if !answered || socket.send(Message::Ping(Bytes::new())).await.is_err() {
                    break;
                }
                answered = false;
            }
        }
    }
    let _ = tokio::task::spawn_blocking(move || studio.disconnect(&session)).await;
}
