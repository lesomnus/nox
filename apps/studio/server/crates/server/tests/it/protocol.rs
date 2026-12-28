use reqwest::StatusCode;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::support::*;

#[tokio::test]
async fn two_clients_read_one_state_and_both_hear_a_change() {
    let server = Server::start(&[("app/card.tsx", "one")]).await;
    let (a, b) = (server.client("human").await, server.client("human").await);
    let (mut hears_a, mut hears_b) = (a.subscribe().await, b.subscribe().await);
    let first = a.open("app/card.tsx").await;
    let second = b.open("app/card.tsx").await;
    assert_eq!(first.id, second.id);
    assert_eq!(first.revision, second.revision);
    // sha256("one"), the same as the TypeScript revision().
    assert_eq!(
        first.revision,
        "7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed"
    );

    a.save(&first, "two").await;
    let (from_a, from_b) = (
        hears_a.wait("document.changed").await,
        hears_b.wait("document.changed").await,
    );
    assert_eq!(from_a, from_b);
    assert_eq!(from_a["document"]["source"], "two");
    assert_eq!(from_a["previousRevision"], first.revision);
    assert_eq!(from_a["origin"]["session"], a.session);
    assert_eq!(b.read(&first.id).await.source, "two");
    assert_eq!(server.text("app/card.tsx"), "two");
}

#[tokio::test]
async fn the_state_says_whose_key_asks_for_it() {
    let server = Server::start(&[]).await;
    let (human, ai) = (server.client("human").await, server.client("ai").await);
    for client in [&human, &ai] {
        let state = client.ok("state.read", json!({})).await;
        assert_eq!(state["session"], client.session);
    }
}

#[tokio::test]
async fn a_resent_request_is_applied_once_and_gets_the_stored_response() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let mut events = a.subscribe().await;
    let params = a.save_params(&document, "two").await;
    let first = a.send("save-1", "document.save", params.clone()).await;
    assert_eq!(first.0, 200);
    // Applying it again would fail: the base revision is gone.
    let again = a.send("save-1", "document.save", params.clone()).await;
    assert_eq!(first, again);
    // The order of the keys does not make it another request.
    let mut reversed = serde_json::Map::new();
    for (name, value) in params.as_object().unwrap().iter().rev() {
        reversed.insert(name.clone(), value.clone());
    }
    let again = a.send("save-1", "document.save", reversed.into()).await;
    assert_eq!(first, again);
    let mut other = params.clone();
    other["source"] = json!("three");
    let (status, reply) = a.send("save-1", "document.save", other).await;
    assert_eq!(
        (status, &reply["error"]["code"]),
        (409, &json!("request_id_reused"))
    );

    // Failures are answers too.
    let failed = a.send("save-2", "document.save", params.clone()).await;
    assert_eq!(failed.1["error"]["code"], "revision_conflict");
    write(&server.path("card.tsx"), "one");
    assert_eq!(a.send("save-2", "document.save", params).await, failed);

    // Request IDs belong to a session, and the answer outlives it.
    let b = server.client("human").await;
    assert!(b.send("save-1", "session.close", json!({})).await.0 == 200);
    assert!(b.send("save-1", "session.close", json!({})).await.0 == 200);
    assert_eq!(b.err("state.read", json!({})).await, "session_invalid");
    let changed = events.wait("document.changed").await;
    assert_eq!(changed["document"]["source"], "two");
}

#[tokio::test]
async fn concurrent_copies_of_one_request_are_applied_once() {
    let server = Server::start(&[("card.tsx", "0")]).await;
    let a = server.client("human").await;
    let document = a.open("card.tsx").await;
    let params = a.save_params(&document, "1").await;
    let copies = (0..12).map(|_| a.send("same", "document.save", params.clone()));
    let replies = futures_util::future::join_all(copies).await;
    assert!(replies.iter().all(|r| *r == replies[0] && r.0 == 200));
}

#[tokio::test]
async fn a_dropped_subscription_resumes_from_the_latest_snapshot() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let b = server.client("human").await;
    let document = a.open("card.tsx").await;
    let dropped = b.subscribe().await;
    let seen = dropped.snapshot["seq"].as_u64().unwrap();
    drop(dropped);
    a.save(&document, "two").await;
    let mut events = b.subscribe().await;
    assert!(events.snapshot["seq"].as_u64().unwrap() > seen);
    assert_eq!(events.snapshot["state"]["documents"][0]["source"], "two");
    // Nothing between the snapshot and the first event is lost (event() checks the sequence).
    let document = a.read(&document.id).await;
    a.save(&document, "three").await;
    let changed = events.wait("document.changed").await;
    assert_eq!(changed["document"]["source"], "three");
}

#[tokio::test]
async fn a_stream_that_falls_behind_gets_a_new_snapshot() {
    let source = "x".repeat(1024 * 1024);
    let server = Server::start(&[("card.tsx", &source)]).await;
    let a = server.client("human").await;
    a.open("card.tsx").await;
    // This socket is not read while more events are issued than the server buffers, and the
    // events are too large for the kernel to hold them all.
    let mut slow = a.subscribe().await;
    for i in 0..1200 {
        if i < 24 {
            write(&server.path("card.tsx"), &format!("{i:02}{source}"));
            a.open("card.tsx").await;
        } else {
            a.ok("session.open", json!({ "kind": "human", "label": "" }))
                .await;
        }
    }
    let snapshot = slow.until_snapshot().await;
    assert_eq!(
        snapshot["state"]["documents"][0]["source"]
            .as_str()
            .unwrap()
            .len(),
        source.len() + 2
    );
    a.ok("session.open", json!({ "kind": "human", "label": "last" }))
        .await;
    loop {
        if slow.wait("session.opened").await["session"]["label"] == "last" {
            break;
        }
    }
}

#[tokio::test]
async fn requests_need_a_token_a_known_host_and_an_allowed_origin() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let url = format!("http://{}/v1/rpc", server.address);
    let body = json!({ "requestId": "x", "op": "state.read", "params": {} });
    let request = || {
        a.http
            .post(&url)
            .header("x-nox-session", &a.key)
            .json(&body)
    };
    let code = |response: reqwest::Response| async move {
        let status = response.status();
        let reply: Value = response.json().await.unwrap();
        (
            status,
            reply["error"]["code"].as_str().unwrap_or("").to_owned(),
        )
    };
    let expect = |status, code: &str| (status, code.to_owned());

    assert_eq!(
        code(request().send().await.unwrap()).await,
        expect(StatusCode::UNAUTHORIZED, "unauthorized")
    );
    assert_eq!(
        code(request().bearer_auth("wrong").send().await.unwrap()).await,
        expect(StatusCode::UNAUTHORIZED, "unauthorized")
    );
    for origin in ["http://evil.example", "null", "http://127.0.0.1:60100"] {
        let response = request().bearer_auth(TOKEN).header("origin", origin);
        assert_eq!(
            code(response.send().await.unwrap()).await,
            expect(StatusCode::FORBIDDEN, "forbidden_origin")
        );
    }
    // DNS rebinding: the connection reaches loopback under another name.
    let response = request().bearer_auth(TOKEN).header("host", "evil.example");
    assert_eq!(
        code(response.send().await.unwrap()).await,
        expect(StatusCode::FORBIDDEN, "forbidden_host")
    );
    let response = request()
        .bearer_auth(TOKEN)
        .header("origin", ORIGIN)
        .send()
        .await
        .unwrap();
    assert_eq!(response.headers()["access-control-allow-origin"], ORIGIN);
    assert_eq!(code(response).await, expect(StatusCode::OK, ""));
    // Simple cross-site requests cannot be JSON.
    let response = a.http.post(&url).bearer_auth(TOKEN).body(body.to_string());
    assert_eq!(
        code(response.send().await.unwrap()).await,
        expect(StatusCode::BAD_REQUEST, "invalid_request")
    );
    let events = format!("ws://{}/v1/events", server.address);
    assert!(tokio_tungstenite::connect_async(events).await.is_err());
}

#[tokio::test]
async fn the_agent_token_cannot_act_as_a_human() {
    let server = Server::start(&[]).await;
    let human = server.client("human").await;
    let mut agent = server.client("ai").await;
    assert_eq!(
        agent
            .err("session.open", json!({ "kind": "human", "label": "" }))
            .await,
        "forbidden"
    );
    agent.key = human.key.clone();
    assert_eq!(agent.err("state.read", json!({})).await, "session_invalid");
}

#[tokio::test]
async fn paths_outside_the_workspace_are_refused() {
    let outside = workspace(&[("secret.tsx", "secret")]);
    let server = Server::start(&[("a/card.tsx", "one"), ("a/card.scss", "")]).await;
    let a = server.client("human").await;
    let absolute = outside.path().join("secret.tsx");
    let absolute = absolute.to_str().unwrap();
    for path in ["../x.tsx", "a/../../x.tsx", "/etc/passwd", absolute] {
        assert_eq!(
            a.err("document.open", json!({ "path": path })).await,
            "path_outside_workspace",
            "{path}"
        );
    }
    for (path, code) in [
        ("a/card.scss", "unsupported_file"),
        ("a", "unsupported_file"),
        ("a/none.tsx", "document_missing"),
        ("", "invalid_request"),
    ] {
        assert_eq!(a.err("document.open", json!({ "path": path })).await, code);
    }
    assert_eq!(
        a.err("document.read", json!({ "document": "d-unknown" }))
            .await,
        "document_not_found"
    );
}

#[tokio::test]
async fn a_silent_session_expires_but_a_connected_one_does_not() {
    let server = Server::start(&[]).await;
    let connected = server.client("human").await;
    let silent = server.client("human").await;
    let mut events = connected.subscribe().await;
    server.clock.advance(5 * 60_000);
    server.studio.tick();
    let closed = events.wait("session.closed").await;
    assert_eq!(
        closed,
        json!({ "session": silent.session, "reason": "expired" })
    );
    connected.ok("state.read", json!({})).await;
    assert_eq!(silent.err("state.read", json!({})).await, "session_invalid");
}

#[tokio::test]
async fn only_loopback_addresses_are_served() {
    let server = Server::start(&[]).await;
    let listener = TcpListener::bind("0.0.0.0:0").await.unwrap();
    let access = nox_studio_server::http::Access {
        token: TOKEN.into(),
        agent_token: AGENT_TOKEN.into(),
        origins: vec![],
        hosts: vec![],
    };
    let result = nox_studio_server::http::serve(
        listener,
        server.studio.clone(),
        access,
        std::future::pending(),
    )
    .await;
    assert_eq!(
        result.unwrap_err().kind(),
        std::io::ErrorKind::PermissionDenied
    );
}

#[tokio::test]
async fn malformed_requests_are_named_and_change_nothing() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let a = server.client("human").await;
    let (status, reply) = a.send("m-1", "no.such.op", json!({})).await;
    assert_eq!((status, &reply["requestId"]), (400, &json!("m-1")));
    assert_eq!(reply["error"]["code"], "invalid_request");
    let typo = json!({ "path": "card.tsx", "pth": 1 });
    assert_eq!(a.err("document.open", typo).await, "invalid_request");
    let (_, reply) = a.send(&"x".repeat(129), "state.read", json!({})).await;
    assert_eq!(reply["error"]["code"], "invalid_request");
}

#[test]
fn the_program_reports_its_address_and_stops_with_its_parent() {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};

    let dir = workspace(&[("card.tsx", "one")]);
    let mut child = Command::new(env!("CARGO_BIN_EXE_nox-studio-server"))
        .args(["--root", dir.path().to_str().unwrap()])
        .args(["--port", "0", "--exit-with-stdin"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut line = String::new();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    output.read_line(&mut line).unwrap();
    let ready: Value = serde_json::from_str(&line).unwrap();
    assert_eq!(ready["event"], "ready");
    let url = format!("{}/v1/rpc", ready["url"].as_str().unwrap());
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let reply: Value = runtime.block_on(async {
        let response = reqwest::Client::new()
            .post(url)
            .bearer_auth(ready["token"].as_str().unwrap())
            .json(&json!({
                "requestId": "1",
                "op": "session.open",
                "params": { "kind": "human", "label": "" },
            }))
            .send()
            .await
            .unwrap();
        response.json().await.unwrap()
    });
    assert_eq!(reply["ok"], true, "{reply}");
    drop(child.stdin.take());
    assert!(child.wait().unwrap().success());
}

#[tokio::test]
async fn a_session_that_does_nothing_can_end_with_its_stream_open() {
    let server = Server::start(&[("card.tsx", "one")]).await;
    let human = server.client("human").await;
    let mut events = human.subscribe().await;
    let open = json!({ "kind": "ai", "label": "Chat", "idleMs": 10_000 });
    let opened = human.ok("session.open", open).await;
    let short = json!({ "kind": "ai", "label": "Chat", "idleMs": 1 });
    assert_eq!(human.err("session.open", short).await, "invalid_request");
    let mut idle = server.client("ai").await;
    let id = opened["session"]["id"].clone();
    idle.key = opened["key"].as_str().unwrap().to_owned();
    idle.session = id.as_str().unwrap().to_owned();
    let _stream = idle.subscribe().await;

    // An open task keeps it, however long the answer takes.
    let document = human.open("card.tsx").await;
    let task = begin(&human, &idle, &[&document]).await;
    server.clock.advance(20_000);
    human.ok("state.read", json!({})).await;
    human.ok("task.rollback", json!({ "task": task })).await;
    human.ok("state.read", json!({})).await;
    let closed = events.wait("session.closed").await;
    assert_eq!(closed, json!({ "session": id, "reason": "expired" }));
    assert_eq!(idle.err("state.read", json!({})).await, "session_invalid");
}
