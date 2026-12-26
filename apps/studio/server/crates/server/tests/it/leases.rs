use serde_json::{Value, json};

use crate::support::*;

fn grant(document: &Document, token: u64) -> Value {
    json!([{ "document": document.id, "token": token }])
}

fn save(document: &Document, token: u64, source: &str) -> Value {
    json!({
        "document": document.id,
        "token": token,
        "baseRevision": document.revision,
        "source": source,
    })
}

/// The token this session holds, from the public state.
async fn token(client: &Client, document: &Document) -> Option<u64> {
    let state = client.ok("state.read", json!({})).await;
    state["leases"]
        .as_array()
        .unwrap()
        .iter()
        .find(|l| l["document"] == document.id && l["owner"] == client.session)
        .and_then(|l| l["token"].as_u64())
}

async fn three(server: &Server) -> (Client, Client, Client) {
    (
        server.client("human").await,
        server.client("ai").await,
        server.client("human").await,
    )
}

#[tokio::test]
async fn one_session_edits_a_file_while_others_watch_and_edit_other_files() {
    let server = Server::start(&[("a.tsx", "a"), ("b.tsx", "b")]).await;
    let (owner, other) = (server.client("human").await, server.client("human").await);
    let (a, b) = (owner.open("a.tsx").await, owner.open("b.tsx").await);
    let mut events = other.subscribe().await;
    assert_eq!(
        owner.err("document.save", save(&a, 1, "x")).await,
        "lease_required"
    );
    let mine = owner.acquire(&a.id).await;
    let changed = events.wait("lease.changed").await;
    assert_eq!(changed["lease"]["owner"], owner.session);

    let reply = other
        .call("lease.acquire", json!({ "documents": [a.id] }))
        .await;
    assert_eq!(reply["error"]["code"], "lease_held");
    let conflict = &reply["error"]["details"]["conflicts"][0];
    assert_eq!(conflict["owner"], owner.session);
    // Knowing the token is not enough; the session must own it.
    assert_eq!(
        other.err("document.save", save(&a, mine, "x")).await,
        "lease_held"
    );
    other.save(&b, "b2").await;
    owner.ok("document.save", save(&a, mine, "a2")).await;
    // Reading and events need no lease.
    assert_eq!(other.read(&a.id).await.source, "a2");
    loop {
        let changed = events.wait("document.changed").await;
        if changed["document"]["id"] == a.id {
            assert_eq!(changed["document"]["source"], "a2");
            break;
        }
    }
    owner
        .ok("lease.release", json!({ "leases": grant(&a, mine) }))
        .await;
    other.acquire(&a.id).await;
}

#[tokio::test]
async fn several_files_are_acquired_together_or_not_at_all() {
    let server = Server::start(&[("a.tsx", "a"), ("b.tsx", "b"), ("c.tsx", "c")]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let (a, b, c) = (
        x.open("a.tsx").await,
        x.open("b.tsx").await,
        x.open("c.tsx").await,
    );
    x.acquire(&b.id).await;
    let all = json!({ "documents": [a.id, b.id, c.id] });
    assert_eq!(y.err("lease.acquire", all.clone()).await, "lease_held");
    // Neither a nor c was kept.
    x.ok("lease.acquire", all).await;
    let unknown = json!({ "documents": [a.id, "d-unknown"] });
    assert_eq!(x.err("lease.acquire", unknown).await, "document_not_found");
    for documents in [json!([]), json!([a.id, a.id])] {
        let params = json!({ "documents": documents });
        assert_eq!(x.err("lease.acquire", params).await, "invalid_request");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn racing_for_a_lease_has_one_winner() {
    let server = Server::start(&[("a.tsx", "a"), ("b.tsx", "b")]).await;
    let first = server.client("human").await;
    let (a, b) = (first.open("a.tsx").await, first.open("b.tsx").await);
    for _ in 0..10 {
        let mut clients = Vec::new();
        for _ in 0..8 {
            clients.push(server.client("human").await);
        }
        let races = clients.iter().enumerate().map(|(i, client)| {
            // Opposite orders must not deadlock or split the pair.
            let documents = if i % 2 == 0 {
                [&a.id, &b.id]
            } else {
                [&b.id, &a.id]
            };
            client.call("lease.acquire", json!({ "documents": documents }))
        });
        let replies = futures_util::future::join_all(races).await;
        let won: Vec<_> = (0..clients.len())
            .filter(|i| replies[*i]["ok"] == true)
            .collect();
        assert_eq!(won.len(), 1);
        clients[won[0]].ok("session.close", json!({})).await;
    }
}

#[tokio::test]
async fn a_lease_expires_unless_it_is_renewed() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let a = x.open("a.tsx").await;
    let old = x.acquire(&a.id).await;
    let renew = json!({ "leases": grant(&a, old) });
    for _ in 0..3 {
        server.clock.advance(59_999);
        x.ok("lease.renew", renew.clone()).await;
    }
    let want = json!({ "documents": [a.id] });
    assert_eq!(y.err("lease.acquire", want).await, "lease_held");
    server.clock.advance(60_000);
    assert_eq!(x.err("lease.renew", renew).await, "lease_required");
    let new = y.acquire(&a.id).await;
    assert!(new > old);
    assert_eq!(
        x.err("document.save", save(&a, old, "late")).await,
        "lease_held"
    );
    // The same session with a token from an earlier holding is late as well.
    server.clock.advance(60_000);
    x.acquire(&a.id).await;
    assert_eq!(
        x.err("document.save", save(&a, old, "late")).await,
        "lease_stale"
    );
    assert_eq!(server.text("a.tsx"), "a");
    for ttl in [0, 999, 300_001] {
        let params = json!({ "documents": [a.id], "ttlMs": ttl });
        assert_eq!(x.err("lease.acquire", params).await, "invalid_request");
    }
}

/// Waits until everybody knows whether the session has an event stream.
async fn connected(watcher: &mut Events, client: &Client, connected: bool) {
    loop {
        let session = watcher.wait("session.changed").await["session"].clone();
        if session["id"] == client.session && session["connected"] == connected {
            return;
        }
    }
}

#[tokio::test]
async fn a_session_that_comes_back_at_once_keeps_its_lease() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let a = x.open("a.tsx").await;
    let mut watcher = y.subscribe().await;
    let stream = x.subscribe().await;
    let token = x.acquire(&a.id).await;
    drop(stream);
    connected(&mut watcher, &x, false).await;
    server.clock.advance(1_000);
    server.studio.tick();
    let stream = x.subscribe().await;
    assert_eq!(stream.snapshot["state"]["leases"][0]["token"], token);
    server.clock.advance(10_000);
    server.studio.tick();
    assert_eq!(x.owner(&a).await.as_ref(), Some(&x.session));

    // An open stream alone does not renew.
    server.clock.advance(60_000);
    y.acquire(&a.id).await;
    assert_eq!(
        x.err("document.save", save(&a, token, "late")).await,
        "lease_held"
    );
}

#[tokio::test]
async fn a_session_that_goes_away_frees_its_files_and_discards_its_drag() {
    let server = Server::start(&[("a.tsx", "a"), ("b.tsx", "b")]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let (a, b) = (x.open("a.tsx").await, x.open("b.tsx").await);
    let mut watcher = y.subscribe().await;
    let stream = x.subscribe().await;
    let task = begin(&x, &x, &[&a]).await;
    x.batch(&task, json!([set(&a, "a", "dragged")])).await;
    x.acquire(&b.id).await;
    drop(stream);
    connected(&mut watcher, &x, false).await;
    server.clock.advance(1_200);
    server.studio.tick();
    let mut free = Vec::new();
    for _ in 0..2 {
        let change = watcher.wait("lease.changed").await;
        assert_eq!(change["reason"], "disconnected");
        assert_eq!(change["lease"], Value::Null);
        free.push(change["document"].as_str().unwrap().to_owned());
    }
    free.sort();
    let mut both = vec![a.id.clone(), b.id.clone()];
    both.sort();
    assert_eq!(free, both);
    y.acquire(&a.id).await;
    assert_eq!(server.text("a.tsx"), "a");
    assert_eq!(
        x.err("task.preview", json!({ "task": task })).await,
        "task_closed"
    );
    // The session itself goes on, for a tab that slept.
    x.acquire(&b.id).await;
}

#[tokio::test]
async fn a_client_without_a_stream_keeps_its_lease() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let x = server.client("human").await;
    let a = x.open("a.tsx").await;
    x.acquire(&a.id).await;
    server.clock.advance(50_000);
    server.studio.tick();
    assert_eq!(x.owner(&a).await.as_ref(), Some(&x.session));
}

#[tokio::test]
async fn sessions_have_distinct_names_and_colors() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let x = server.client("human").await;
    let mut seen = Vec::new();
    for (kind, label) in [
        ("human", "Window 1"),
        ("human", "Window 1"),
        ("human", ""),
        ("ai", "Claude 5"),
        ("ai", "Claude 5"),
    ] {
        let params = json!({ "kind": kind, "label": label });
        let session = x.ok("session.open", params).await["session"].clone();
        seen.push((
            session["label"].as_str().unwrap().to_owned(),
            session["color"].as_u64().unwrap(),
        ));
    }
    let labels: Vec<_> = seen.iter().map(|s| s.0.as_str()).collect();
    assert_eq!(
        labels,
        ["Window 1", "Window 2", "Window", "Claude 5", "Claude 5 (2)"]
    );
    let colors: std::collections::BTreeSet<_> = seen.iter().map(|s| s.1).collect();
    assert_eq!(colors.len(), 5);
}

#[tokio::test]
async fn a_tool_session_reads_and_never_edits() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let tool = server.client("tool").await;
    let a = tool.open("a.tsx").await;
    let want = json!({ "documents": [a.id] });
    assert_eq!(tool.err("lease.acquire", want).await, "forbidden");
}

#[tokio::test]
async fn delegation_moves_the_lease_and_returns_it() {
    let server = Server::start(&[("a.tsx", "a"), ("b.tsx", "b")]).await;
    let (human, ai, third) = three(&server).await;
    let a = human.open("a.tsx").await;
    let before = human.acquire(&a.id).await;
    let delegate = json!({ "leases": grant(&a, before), "to": ai.session });
    let given = human.ok("lease.delegate", delegate.clone()).await;
    let lease = &given["leases"][0];
    assert_eq!(lease["owner"], ai.session);
    assert_eq!(lease["delegatedFrom"], human.session);

    // The previous owner's requests that were still under way are refused.
    assert_eq!(
        human.err("document.save", save(&a, before, "late")).await,
        "lease_held"
    );
    let want = json!({ "documents": [a.id] });
    for client in [&human, &third] {
        assert_eq!(
            client.err("lease.acquire", want.clone()).await,
            "lease_held"
        );
    }
    let its = lease["token"].as_u64().unwrap();
    ai.ok("lease.release", json!({ "leases": grant(&a, its) }))
        .await;
    let after = token(&human, &a).await.unwrap();
    assert!(after > its && its > before);
    assert_eq!(third.err("lease.acquire", want).await, "lease_held");
    // Still refused after the lease came back: the token is older.
    assert_eq!(
        human.err("document.save", save(&a, before, "late")).await,
        "lease_stale"
    );
    human.ok("document.save", save(&a, after, "a2")).await;

    // Only a human can delegate, only to an AI, and only what it holds.
    let theirs = third.open("b.tsx").await;
    let held = third.acquire(&theirs.id).await;
    let code = |client: &Client, params: Value| client.err("lease.delegate", params);
    let to_human = json!({ "leases": grant(&theirs, held), "to": human.session });
    assert_eq!(code(&third, to_human).await, "delegation_invalid");
    let not_mine = json!({ "leases": grant(&theirs, held), "to": ai.session });
    assert_eq!(code(&human, not_mine).await, "lease_held");
    assert_eq!(code(&human, delegate).await, "lease_stale");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn nobody_can_step_in_during_a_delegation() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (human, ai, third) = three(&server).await;
    let a = human.open("a.tsx").await;
    let mut mine = human.acquire(&a.id).await;
    let documents = json!({ "documents": [a.id] });
    let racing = tokio::spawn(async move {
        let mut attempts = 0;
        loop {
            let reply = third.call("lease.acquire", documents.clone()).await;
            assert_eq!(reply["error"]["code"], "lease_held");
            attempts += 1;
            if attempts == 300 {
                return;
            }
        }
    });
    while !racing.is_finished() {
        let params = json!({ "leases": grant(&a, mine), "to": ai.session });
        let given = human.ok("lease.delegate", params).await;
        let its = given["leases"][0]["token"].as_u64().unwrap();
        ai.ok("lease.release", json!({ "leases": grant(&a, its) }))
            .await;
        mine = token(&human, &a).await.unwrap();
    }
    racing.await.unwrap();
}

#[tokio::test]
async fn a_delegated_lease_returns_after_expiry_reclaim_or_the_end_of_the_ai() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (human, ai, third) = three(&server).await;
    let a = human.open("a.tsx").await;
    let _connected = human.subscribe().await;
    let hand_over = || async {
        let mine = human.acquire(&a.id).await;
        let params = json!({ "leases": grant(&a, mine), "to": ai.session });
        human.ok("lease.delegate", params).await;
        assert_eq!(token(&human, &a).await, None);
    };
    let documents = json!({ "documents": [a.id] });

    hand_over().await;
    server.clock.advance(60_000);
    assert!(token(&human, &a).await.is_some());

    hand_over().await;
    assert_eq!(
        third.err("lease.reclaim", documents.clone()).await,
        "delegation_invalid"
    );
    let back = human.ok("lease.reclaim", documents.clone()).await;
    assert_eq!(back["leases"][0]["owner"], human.session);
    assert_eq!(
        human.err("lease.reclaim", documents.clone()).await,
        "delegation_invalid"
    );

    hand_over().await;
    ai.ok("session.close", json!({})).await;
    assert!(token(&human, &a).await.is_some());
}

#[tokio::test]
async fn a_delegated_lease_becomes_free_if_the_original_session_is_gone() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (human, ai, third) = three(&server).await;
    let a = human.open("a.tsx").await;
    let mine = human.acquire(&a.id).await;
    let params = json!({ "leases": grant(&a, mine), "to": ai.session });
    human.ok("lease.delegate", params).await;
    human.ok("session.close", json!({})).await;
    // The AI may finish.
    let want = json!({ "documents": [a.id] });
    assert_eq!(third.err("lease.acquire", want).await, "lease_held");
    let its = token(&ai, &a).await.unwrap();
    ai.ok("lease.release", json!({ "leases": grant(&a, its) }))
        .await;
    third.acquire(&a.id).await;
}

#[tokio::test]
async fn an_external_save_fences_the_owner_without_freeing_the_file() {
    let server = Server::start(&[("a.tsx", "a")]).await;
    let (x, y) = (server.client("human").await, server.client("human").await);
    let a = x.open("a.tsx").await;
    let old = x.acquire(&a.id).await;
    let mut events = x.subscribe().await;
    write(&server.path("a.tsx"), "external");
    // The watcher noticed it before the request came. The token is old because of that save.
    server.studio.refresh();
    let reply = x.call("document.save", save(&a, old, "stale")).await;
    assert_eq!(reply["error"]["code"], "revision_conflict");
    let now = x.read(&a.id).await.revision;
    assert_eq!(reply["error"]["details"]["revision"], now);
    let changed = events.wait("lease.changed").await;
    assert_eq!(changed["reason"], "external_change");
    let new = changed["lease"]["token"].as_u64().unwrap();
    let want = json!({ "documents": [a.id] });
    assert_eq!(y.err("lease.acquire", want).await, "lease_held");
    // The new token does not help a request made for the old content.
    assert_eq!(
        x.err("document.save", save(&a, new, "stale")).await,
        "revision_conflict"
    );
    let latest = x.read(&a.id).await;
    let current = x.acquire(&a.id).await;
    x.ok("document.save", save(&latest, current, "a2")).await;
    assert_eq!(server.text("a.tsx"), "a2");
}
