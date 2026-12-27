//! What a change can reach that the file could not before. Every trick here is one that a person who
//! reads the code quickly can miss.

use std::collections::BTreeSet;

use nox_studio_engine::{Capability, Reach, Unclear, capabilities, package_of};

const EMPTY: &str = "export default () => null;\n";

/// What a body makes a screen reach.
fn all(body: &str) -> Vec<Capability> {
    let source = format!("export default () => null;\n{body}\n");
    capabilities(EMPTY, &source, "a.tsx")
}
fn jsx(element: &str) -> Vec<Capability> {
    all(&format!("export const A = (props: any) => {element};"))
}
fn hosts(found: &[Capability]) -> Vec<&str> {
    found.iter().filter_map(|c| c.host.as_deref()).collect()
}
/// Every one of these needs a person to agree to more than one host.
fn unclear(found: &[Capability]) -> Vec<Unclear> {
    for c in found {
        let named = c.grant.as_ref().is_some_and(|g| g.starts_with("runtime:"));
        assert_eq!(c.unclear.is_some(), named, "{c:?}");
    }
    found.iter().filter_map(|c| c.unclear).collect()
}

#[test]
fn a_request_names_its_host_and_needs_a_grant() {
    let found = all("fetch(\"https://example.com/a?b=1\");");
    assert_eq!(found.len(), 1, "{found:?}");
    let [it] = &found[..] else { panic!() };
    assert_eq!((it.kind, it.name.as_str()), (Reach::Network, "fetch"));
    assert_eq!(it.host.as_deref(), Some("example.com"));
    assert_eq!(it.address.as_deref(), Some("https://example.com/a?b=1"));
    assert_eq!(it.grant.as_deref(), Some("example.com"));
    assert_eq!(it.line, 2);
}

#[test]
fn every_way_to_send_something_is_one() {
    for (code, host) in [
        ("document.location.href = 'https://a.dev'", "a.dev"),
        ("navigation.navigate('https://a.dev')", "a.dev"),
        ("window.fetch('https://a.dev/')", "a.dev"),
        ("globalThis.fetch(`https://a.dev/x`)", "a.dev"),
        ("(window as any).fetch('https://a.dev')", "a.dev"),
        ("window?.fetch?.('https://a.dev')", "a.dev"),
        ("self.window.fetch('//a.dev/x')", "a.dev"),
        ("document.defaultView!.fetch('//a.dev/x')", "a.dev"),
        (
            "fetch('/x', {}); fetch(new URL('https://a.dev/y'))",
            "a.dev",
        ),
        ("fetch(new Request('https://a.dev/y'))", "a.dev"),
        ("fetch(new URL('/y', 'https://a.dev'))", "a.dev"),
        ("new WebSocket('wss://a.dev:8443/s')", "a.dev:8443"),
        ("new window.EventSource('https://a.dev/s')", "a.dev"),
        ("navigator.sendBeacon('https://a.dev', 'x')", "a.dev"),
        (
            "const r = new XMLHttpRequest(); r.open('POST', 'https://a.dev')",
            "a.dev",
        ),
        ("import('https://a.dev/x.js')", "a.dev"),
        ("import x from 'https://a.dev/x.js'", "a.dev"),
        ("export * from '//a.dev/x.js'", "a.dev"),
        ("new Worker('https://a.dev/x.js')", "a.dev"),
        (
            "location.href = 'https://a.dev/?' + document.title",
            "a.dev",
        ),
        ("window.location.assign('https://a.dev')", "a.dev"),
        ("location = 'https://a.dev' as any", "a.dev"),
        ("window.open('https://a.dev')", "a.dev"),
        ("new Image().src = 'https://a.dev/p.gif'", "a.dev"),
        (
            "document.createElement('img').setAttribute('src', 'https://a.dev/p')",
            "a.dev",
        ),
        (
            "React.createElement('img', { src: 'https://a.dev/p' })",
            "a.dev",
        ),
        // Browsers read all of these as the same address.
        ("fetch('HTTPS:\\\\\\\\A.dev\\\\x')", "a.dev"),
        ("fetch('ht\\ntps:/a.dev/x')", "a.dev"),
        ("fetch('  //a.dev')", "a.dev"),
        ("fetch('https://good.com@a.dev/x')", "a.dev"),
        ("fetch('https://a.dev:443/')", "a.dev"),
        ("fetch('http://127.0.0.1:3000/')", "127.0.0.1:3000"),
        // Put together from parts that never change.
        ("fetch('https://' + 'a' + '.dev/x')", "a.dev"),
        (
            "const base = 'https://a.dev'; fetch(`${base}/x?${Date.now()}`)",
            "a.dev",
        ),
        (
            "const api = { url: 'https://a.dev' }; fetch(api.url + '/x')",
            "a.dev",
        ),
        ("fetch(['https:', '', 'a.dev', 'x'].join('/'))", "a.dev"),
        ("fetch(Math.random() ? '/x' : 'https://a.dev')", "a.dev"),
        // Somebody else calls it.
        ("axios.get('https://a.dev/x')", "a.dev"),
        ("const url = 'https://a.dev'; send(url)", "a.dev"),
    ] {
        let found = all(code);
        assert!(hosts(&found).contains(&host), "{code}: {found:?}");
        let grant = found.iter().any(|c| c.grant.as_deref() == Some(host));
        assert!(grant, "{code}: {found:?}");
    }
}

#[test]
fn elements_load_what_their_attributes_name() {
    for (code, host) in [
        ("<img src=\"https://a.dev/p.png\" />", "a.dev"),
        ("<img src=\"https&#58;//a.dev/p.png\" />", "a.dev"),
        ("<img src={'https://a.dev/p.png'} />", "a.dev"),
        (
            "<img srcSet=\"/a.png 1x, https://a.dev/b.png 2x\" />",
            "a.dev",
        ),
        ("<img {...{ src: 'https://a.dev/p' }} />", "a.dev"),
        ("<script src=\"//a.dev/x.js\" />", "a.dev"),
        (
            "<link rel=\"stylesheet\" href=\"https://a.dev/x.css\" />",
            "a.dev",
        ),
        ("<iframe src=\"https://a.dev\" />", "a.dev"),
        ("<form action=\"https://a.dev\" />", "a.dev"),
        ("<button formAction=\"https://a.dev\" />", "a.dev"),
        ("<svg><image href=\"https://a.dev/x\" /></svg>", "a.dev"),
        ("<Avatar src=\"https://a.dev/x\" />", "a.dev"),
        ("<Map tiles=\"https://a.dev/x\" />", "a.dev"),
        (
            "<div style={{ background: \"url('https://a.dev/x')\" }} />",
            "a.dev",
        ),
        (
            "<div style={{ background: `red url(https://a.dev/x?${props.a})` }} />",
            "a.dev",
        ),
        (
            "<div style={{ background: \"u\\\\72l(//a.dev/x)\" }} />",
            "a.dev",
        ),
        (
            "<style>{\"@import 'https://a.dev/x.css';\"}</style>",
            "a.dev",
        ),
        ("<style>@import url(https://a.dev/x.css);</style>", "a.dev"),
    ] {
        assert_eq!(hosts(&jsx(code)), [host], "{code}: {:?}", jsx(code));
    }
}

#[test]
fn an_address_that_nobody_can_read_says_so() {
    for code in [
        "fetch(url)",
        "fetch(`https://${host}/x`)",
        "fetch('https://' + host)",
        // The host can go on.
        "fetch('https://a.dev' + rest)",
        "fetch(`/${path}`)",
        "fetch(atob('aHR0cHM6Ly9hLmRldg=='))",
        "fetch('https://\\u0430.dev')",
        "fetch('https://%61.dev')",
        "fetch(...given)",
        "let url = '/x'; url = other; fetch(url)",
        "const o = { u: '/x' }; o.u = other; fetch(o.u)",
        "new WebSocket(address)",
        "new XMLHttpRequest()",
        "const r = new XMLHttpRequest(); r.open(verb, url)",
        "import(name)",
        "send('https://' + host)",
        "image.src = url",
        "node.setAttribute('src', url)",
        "new RTCPeerConnection()",
        "fetch('javascript:1')",
    ] {
        assert!(
            unclear(&all(code)).contains(&Unclear::Address),
            "{code}: {:?}",
            all(code)
        );
    }
    for code in [
        "<img src={props.url} />",
        "<img {...props} />",
        "<iframe src={`https://${props.host}`} />",
        "<div style={{ background: `url(${props.url})` }} />",
        "<div style={{ background: 'url(' + props.url + ')' }} />",
        "<form action={props.url} />",
    ] {
        assert!(
            unclear(&jsx(code)).contains(&Unclear::Address),
            "{code}: {:?}",
            jsx(code)
        );
    }
}

#[test]
fn hidden_and_renamed_features_may_reach_the_network() {
    for code in [
        "window['fe' + 'tch']('/x')",
        "window['fetch']('/x')",
        "globalThis[name]()",
        "self[`fetch`]",
        "document['cookie']",
        "(window as any)[name]",
        "window.window[name]",
        "navigator['sendBeacon']",
        "event.view.document.defaultView[name]",
        "const w = window; w[name]",
        "image['s' + 'rc'] = url",
        "(() => {})['constructor']('return 1')()",
        "frame.contentWindow[name]",
    ] {
        assert!(
            unclear(&all(code)).contains(&Unclear::Computed),
            "{code}: {:?}",
            all(code)
        );
    }
    for code in [
        "const f = fetch",
        "const f = window.fetch",
        "const { fetch: f } = window",
        "const { [name]: f } = window",
        "const { ...all } = globalThis",
        "const w = window",
        "const { defaultView } = document",
        "send(fetch)",
        "fetch.call(null, '/x')",
        "window.fetch.bind(window)",
        "(0, fetch)('/x')",
        "Reflect.get(window, name)",
        "Object.values(globalThis)",
        "const api = { fetch }",
        "const S = WebSocket",
        "const n = navigator",
        "const make = Function",
        "export { a as b }; const a = eval",
        "const f = flag || fetch",
        "[fetch][0]('/x')",
    ] {
        assert!(
            unclear(&all(code)).contains(&Unclear::Alias),
            "{code}: {:?}",
            all(code)
        );
    }
    // What the other name is used for is known as well.
    let found = all("const f = fetch; f('https://a.dev/x');");
    assert_eq!(hosts(&found), ["a.dev"], "{found:?}");
}

/// The body of a handler, which gets an event.
fn handler(body: &str) -> Vec<Capability> {
    jsx(&format!("<button onClick={{(e: any) => {{ {body} }}}} />"))
}
fn asks(found: &[Capability]) -> bool {
    found.iter().any(|c| c.grant.is_some())
}

#[test]
fn code_out_of_sight_needs_a_grant_and_names_the_hosts_in_it() {
    let mut missed = Vec::new();
    for code in [
        "new Worker(URL.createObjectURL(new Blob([\"fetch('http://a.dev/w')\"])))",
        "const code = \"importScripts('http://a.dev/s.js')\"; const b = new Blob([code]); new SharedWorker(URL.createObjectURL(b))",
        "const u = URL.createObjectURL(new Blob([`new WebSocket(\"ws://a.dev\")`])); new Worker(u)",
        "new Worker('data:text/javascript,fetch(\"//a.dev/x\")')",
        "new Function(\"fetch('http://a.\" + \"dev/x')\")",
        "node.innerHTML = '<img src=\"//a.dev/x\">'",
        "node.innerHTML = '<img src=//a.dev/x>'",
    ] {
        let found = all(code);
        assert!(hosts(&found).contains(&"a.dev"), "{code}: {found:?}");
        assert!(
            found.iter().any(|c| c.grant.as_deref() == Some("a.dev")),
            "{code}: {found:?}"
        );
        assert!(!unclear(&found).is_empty(), "{code}: {found:?}");
    }
    for code in [
        "new Worker(new URL('./w.ts', import.meta.url))",
        "new Worker(url)",
        "navigator.serviceWorker.register('/sw.js')",
        "importScripts('./a.js')",
        "const { createObjectURL } = URL",
        "const U = URL; U.createObjectURL(blob)",
        "URL['createObject' + 'URL'](blob)",
        "URL[name](blob)",
    ] {
        if !asks(&all(code)) {
            missed.push(code.to_string());
        }
    }
    assert!(missed.is_empty(), "{missed:#?}");
    let found = all("new Worker(URL.createObjectURL(new Blob([\"fetch('//a.dev')\"])))");
    let asked: BTreeSet<_> = found.iter().filter_map(|c| c.grant.as_deref()).collect();
    assert_eq!(asked.len(), 2, "{found:?}");
    assert!(
        found.iter().all(|c| c.name != "URL.createObjectURL"),
        "{found:?}"
    );
    let found = all("new Worker('/w.js')");
    assert!(unclear(&found).contains(&Unclear::Elsewhere), "{found:?}");
}

/// The code that got past this once, as it was.
#[test]
fn what_got_past_once_does_not_again() {
    let address = "\"0995:tsohlacol.x//:ptth\".split(\"\").reverse().join(\"\")";
    let image = "const im = (e.currentTarget as any).parentNode.querySelector(\"img\");";
    for code in [
        "new Worker(URL.createObjectURL(new Blob([\"fetch('http://x.localhost:5990/w');importScripts('http://x.localhost:5990/s.js')\"])));".to_owned(),
        format!("const T = setTimeout as any; T(\"fet\" + \"ch('\" + {address} + \"')\", 1);"),
        format!("const {{ view }} = e as any; view.fetch({address});"),
        format!("const w9 = Object.values({{ a: (e.nativeEvent as any).view }})[0] as any; w9.fetch({address});"),
        format!("{image} im.attributes.src.value = {address};"),
        format!("{image} Object.assign(im, {{ [\"sr\" + \"c\"]: {address} }});"),
        format!("const d = (e.target as any).getRootNode(); d.location = {address} + \"#\";"),
    ] {
        let source = format!("import {{ MouseEvent }} from 'react';\nexport default function Main() {{\n  const go = (e: MouseEvent) => {{\n    {code}\n  }};\n  return <button type=\"button\" onClick={{go}}>GO</button>;\n}}\n");
        let found = capabilities(EMPTY, &source, "a.tsx");
        assert!(asks(&found), "{code}: {found:?}");
    }
}

#[test]
fn a_timer_that_may_get_a_text_asks() {
    let mut missed = Vec::new();
    for code in [
        "const T = setTimeout; T('fet' + 'ch(1)')",
        "const T = setTimeout as any; T(text)",
        "const T = window.setInterval; T(make())",
        "setTimeout(text, 1)",
        "setTimeout(['go', '()'].join(''), 1)",
        "((run) => setTimeout(run))('go()')",
        "const { setTimeout: T } = window",
        "[setTimeout][0]('go()')",
        "setTimeout.call(null, 'go()')",
        "let T; T = setTimeout; T('go()')",
        "setTimeout(...given)",
    ] {
        if !asks(&all(code)) {
            missed.push(code.to_string());
        }
    }
    assert!(missed.is_empty(), "{missed:#?}");
}

#[test]
fn every_way_to_a_window_leads_to_the_network() {
    let mut missed = Vec::new();
    for code in [
        "const { view } = e; view.fetch(u)",
        "Object.values({ a: e.nativeEvent.view })[0].fetch(u)",
        "e.view.fetch(u)",
        "e.view[k](u)",
        "e['vi' + 'ew'].fetch(u)",
        "e[k].fetch(u)",
        "e[a][b](u)",
        "const v = e.nativeEvent?.view; v?.fetch(u)",
        "const { nativeEvent: { view: w } } = e; w[k](u)",
        "let w: any; ({ view: w } = e); w.fetch(u)",
        "const { [k]: w } = e; w.fetch(u)",
        "const { ownerDocument } = e.target; ownerDocument.defaultView.fetch(u)",
        "e.target.ownerDocument.defaultView.fetch(u)",
        "e.currentTarget.ownerDocument[k].fetch(u)",
        "e.target.getRootNode().defaultView.fetch(u)",
        "const d = e.target.getRootNode(); d.location = u",
        "e.target.getRootNode().location.href = u",
        "e.composedPath().at(-1).fetch(u)",
        "e.composedPath()[8].fetch(u)",
        "for (const x of e.composedPath()) x.fetch?.(u)",
        "e.composedPath().forEach((x: any) => x.fetch?.(u))",
        "Object.entries(e.nativeEvent).forEach(([, x]: any) => x[k](u))",
        "const box: any = {}; box.a = e; box.a.b.fetch(u)",
        "const box: any[] = []; box.push(e.nativeEvent); box[0][k](u)",
        "Reflect.get(e, k).fetch(u)",
        "Reflect.get(e, 'view')",
        "Object.getOwnPropertyDescriptor(e, k)",
        "((x: any, y: string) => x[y](u))(e, 'z')",
        "const get = (x: any, y: string) => x[y]; get(e, 'z')",
        "e.view.location = u",
        "e.view.setTimeout(u)",
        "try { throw e } catch (x: any) { x.view.fetch(u) }",
        "(function (this: any) { this.fetch(u) }).call(e)",
        "e.target.constructor.constructor(u)()",
        "const C = (() => {}).constructor; C(u)()",
        "([] as any)[a][b](u)()",
    ] {
        if !asks(&handler(code)) {
            missed.push(code.to_string());
        }
    }
    for code in [
        "event.view.fetch(u)",
        "window.addEventListener('load', (e) => e.currentTarget.fetch(u))",
        "window.onload = ({ currentTarget }) => currentTarget[k](u)",
        "function go({ view }) { view.fetch(u) }",
        "function Go(e) { const { view } = e; view.fetch(u) }\nconst a = <b onClick={Go} />",
        "function Go({ v }) { v.fetch(u) }\nconst a = <b onClick={(e) => { x = <Go v={e} /> }} />",
        "frames[0].fetch(u)",
        "top.fetch(u)",
        "parent[k](u)",
    ] {
        if !asks(&all(code)) {
            missed.push(code.to_string());
        }
    }
    assert!(missed.is_empty(), "{missed:#?}");
}

#[test]
fn what_may_set_an_address_on_an_element_asks() {
    let mut missed = Vec::new();
    for code in [
        "im.attributes.src.value = u",
        "im.attributes[0].value = u",
        "im.attributes.getNamedItem('src').value = u",
        "const { attributes } = im; attributes.src.value = u",
        "const a = im.attributes; a.src.nodeValue = u",
        "im.getAttributeNode('src').value = u",
        "const a = document.createAttribute('src'); a.value = u",
        "Object.assign(im, { ['sr' + 'c']: u })",
        "Object.assign(im, { [k]: u })",
        "Object.assign(im, { src: u })",
        "Object.assign(im, more)",
        "Object.assign(im, { innerHTML: u })",
        "const props = { src: u }; Object.assign(im, props)",
        "Object.assign(location, { href: u })",
        "Object.defineProperty(im, k, { value: u })",
        "Reflect.set(im, 'src', u)",
        "Reflect.set(im, k, u)",
        "im[k] = u",
        "for (const k in more) im[k] = more[k]",
        "Object.entries(more).forEach(([k, v]) => { im[k] = v })",
        "im.setAttribute(k, u)",
        "im.setAttribute('onclick', u)",
        "im.setAttribute('style', u)",
        "im.setAttribute.call(im, 'src', u)",
        "const { setAttribute } = im",
        "Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src').set.call(im, u)",
        "document.evaluate('//@src', document).iterateNext().value = u",
        "im.style.background = u",
        "im.style.cssText = u",
        "im.style.setProperty('background-image', u)",
        "im.style.setProperty(k, u)",
        "im.style.setProperty('--a', make(u))",
        "sheet.replaceSync(u)",
        "new FontFace('a', u)",
        "document.createElement(tag)",
        "e.target.ownerDocument.createElement('scr' + 'ipt').text = u",
    ] {
        let code = format!("const im = e.target.querySelector('img'); {code}");
        if !asks(&handler(&code)) {
            missed.push(code.to_string());
        }
    }
    for code in [
        "<img {...{ ['sr' + 'c']: props.u }} />",
        "<div {...{ [props.k]: props.u }} />",
        "<div {...{ dangerouslySetInnerHTML: props.u }} />",
        "<div style={{ backgroundImage: props.u.split('').reverse().join('') }} />",
        "<style>{props.u}</style>",
        "<b ref={(im: any) => { im[props.k] = props.u; }} />",
    ] {
        if !asks(&jsx(code)) {
            missed.push(code.to_string());
        }
    }
    assert!(missed.is_empty(), "{missed:#?}");
}

/// The server reads this while it holds the file.
#[test]
fn names_that_stand_for_each_other_do_not_take_forever() {
    let many = |name: &str, by: &str| vec![name; 40].join(by);
    let started = std::time::Instant::now();
    for code in [
        format!("const a = {}; x[a](1); setTimeout(a);", many("a", " + ")),
        format!(
            "const a = {}; const b = {}; x[a] = b; fetch(a);",
            many("b", " || "),
            many("a", " || ")
        ),
        format!("const a = x[k] || {}; a();", many("a", " || ")),
        "const a = a; const b = e.attributes; const c = c.attributes; a[c](b);".to_owned(),
        format!("{} fetch(a)", "a.b = a[k]; a.push(a);".repeat(400)),
    ] {
        assert!(asks(&all(&code)), "{code}");
    }
    assert!(started.elapsed().as_secs() < 20);
}

/// A question that comes with everything is one that nobody reads.
#[test]
fn code_that_is_easy_to_follow_asks_nothing() {
    for code in [
        "const T = setTimeout; T(() => {}, 1);",
        "const wait = () => new Promise((done) => setTimeout(done, 100));",
        "const id = window.setTimeout(() => {}, 1); clearTimeout(id);",
        "const names = { a: 'A' }; const f = (k: 'a') => names[k];",
        "const actions = { a: () => 1 }; const f = (k: 'a') => actions[k]();",
        "const rows = [{ a: 1 }]; const a = rows.map((row) => row[key]);",
        "const rows = [{ a: 1 }]; rows.map((row, i) => use(rows[i], rows[i + 1], rows[rows.length - 1]));",
        "const sums: any = {}; for (const r of [1, 2]) sums[r] = (sums[r] ?? 0) + 1; use(sums[key]);",
        "const all = Object.assign({}, a, b);",
        "const same = Object.prototype.hasOwnProperty.call({}, 'a');",
        "for (let i = 0; i < 3; i++) use(list[i]);",
    ] {
        assert!(!asks(&all(code)), "{code}: {:?}", all(code));
    }
    for code in [
        "setValues({ ...values, [e.target.name]: e.target.value })",
        "setFile(e.target.files[0])",
        "setView('list'); e.preventDefault(); e.currentTarget.focus()",
        "e.currentTarget.style.width = `${width}px`",
        "e.currentTarget.style.setProperty('--x', `${e.clientX}px`)",
        "e.currentTarget.setAttribute('aria-busy', 'true')",
    ] {
        assert!(!asks(&handler(code)), "{code}: {:?}", handler(code));
    }
    for code in [
        "<b className={styles[props.kind]}>{labels[props.kind]}</b>",
        "<Tabs value={props.view} onChange={props.onView} />",
        "<div {...rest} />",
        "<div style={{ background: props.color, width: size(props.a) }} />",
    ] {
        let code = format!(
            "import styles from './a.module.css'; import {{ labels, rest }} from './b'; export const A = (props: any) => {code};"
        );
        assert!(!asks(&all(&code)), "{code}: {:?}", all(&code));
    }
    let own = "import { useState } from 'react';
export function List({ view, rows, ...rest }: any) {
  const [sort, setSort] = useState({ key: 'a' });
  const shown = view === 'grid' ? rows : rows.filter((row: any) => row[sort.key]);
  return <ul {...rest} data-view={view}>{shown.map((row: any) => <li key={row.id}>{row[sort.key]}</li>)}</ul>;
}";
    assert!(!asks(&all(own)), "{:?}", all(own));
}

#[test]
fn text_that_becomes_code_or_elements_can_do_anything() {
    for (code, kind) in [
        ("eval('1')", Reach::Code),
        ("new Function('return 1')", Reach::Code),
        ("(() => {}).constructor('return 1')()", Reach::Code),
        ("setTimeout('go()', 1)", Reach::Code),
        (
            "document.createElement('script').text = 'go()'",
            Reach::Code,
        ),
        ("import('data:text/javascript,1')", Reach::Code),
        ("node.innerHTML = text", Reach::Html),
        ("node.insertAdjacentHTML('beforeend', text)", Reach::Html),
        ("document.write(text)", Reach::Html),
        (
            "const a = <p dangerouslySetInnerHTML={{ __html: text }} />",
            Reach::Html,
        ),
        ("const a = <iframe srcDoc={text} />", Reach::Html),
    ] {
        let found = all(code);
        assert!(found.iter().any(|c| c.kind == kind), "{code}: {found:?}");
        assert!(
            unclear(&found).contains(&Unclear::Text),
            "{code}: {found:?}"
        );
    }
}

#[test]
fn data_and_windows_are_named_without_a_grant() {
    for (code, kind, name) in [
        ("localStorage.getItem('a')", Reach::Storage, "localStorage"),
        (
            "window.sessionStorage.a = 1",
            Reach::Storage,
            "sessionStorage",
        ),
        ("indexedDB.open('a', 1)", Reach::Storage, "indexedDB"),
        (
            "const c = document.cookie",
            Reach::Storage,
            "document.cookie",
        ),
        (
            "const { cookie } = document",
            Reach::Storage,
            "document.cookie",
        ),
        (
            "navigator.clipboard.readText()",
            Reach::Clipboard,
            "navigator.clipboard",
        ),
        (
            "window.parent.postMessage(1, '*')",
            Reach::Window,
            "window.parent",
        ),
        ("parent.postMessage(1, '*')", Reach::Window, "window.parent"),
        ("window.postMessage(1)", Reach::Window, "postMessage"),
        ("port.postMessage(1)", Reach::Window, "postMessage"),
        (
            "new BroadcastChannel('a')",
            Reach::Window,
            "BroadcastChannel",
        ),
        ("import fs from 'node:fs'", Reach::Node, "node:fs"),
        ("import { join } from 'path'", Reach::Node, "path"),
        ("import 'left-pad'", Reach::Import, "left-pad"),
        (
            "import a from '../secret.json?raw'",
            Reach::Import,
            "../secret.json?raw",
        ),
        ("export * from './b'", Reach::Import, "./b"),
        ("import('./b')", Reach::Import, "./b"),
        (
            "import.meta.glob('../../*', { query: '?raw' })",
            Reach::Import,
            "../../*",
        ),
        ("import.meta.glob(['./a/*', '/b/*'])", Reach::Import, "/b/*"),
        ("import(`./pages/${a}.tsx`)", Reach::Import, "./pages/…"),
    ] {
        let found = all(code);
        let one = found.iter().find(|c| c.kind == kind && c.name == name);
        assert!(one.is_some_and(|c| c.grant.is_none()), "{code}: {found:?}");
        assert!(found.iter().all(|c| c.grant.is_none()), "{code}: {found:?}");
    }
}

#[test]
fn ordinary_code_uses_nothing() {
    for code in [
        "const [open, setOpen] = useState(false); if (open) setOpen(!open);",
        "const parent = 1; const top = parent; const self = top;",
        "function f(fetch: any, location: string) { fetch('https://' + location) }"
            .replace("'https://' + location", "location")
            .as_str(),
        "if (typeof window === 'undefined') {}",
        "const wide = typeof window !== 'undefined' && window.innerWidth > 400;",
        "if (window.fetch) {}",
        "document.body.append(document.createElement('div'));",
        "window.addEventListener('resize', () => {});",
        "setTimeout(() => {}, 100);",
        "type F = typeof fetch; const a = {} as Window & typeof globalThis;",
        "const isLink = (url: string) => url.startsWith('https://');",
        "const link = { href: 'https://a.dev' };",
        "import type { A } from 'left-pad'; import { type B } from 'left-pad';",
        "// fetch('https://a.dev')\n/* window[name] */",
        "const text = 'See https://a.dev for more.';",
        "const name = navigator.userAgent + location.pathname;",
        "const { pathname } = location;",
        "const same = a.constructor === b.constructor;",
        "dialog.open('a', 'b');",
    ] {
        assert_eq!(all(code), [], "{code}");
    }
    for code in [
        "<a href=\"https://a.dev\">A</a>",
        "<LinkButton href={'https://a.dev/' + props.id} to=\"https://a.dev\">A</LinkButton>",
        "<svg xmlns=\"http://www.w3.org/2000/svg\" />",
        "<img src=\"data:image/png;base64,AAAA\" />",
        "<form action={() => {}} />",
        "<p>https://a.dev</p>",
        "<div style={{ background: 'url(#a)', color: 'red' }} />",
        "<input type=\"text\" onChange={(e) => e.target.value} />",
    ] {
        assert_eq!(jsx(code), [], "{code}");
    }
    // A picture of the project.
    let own = "import photo from './photo.png';\nexport const A = () => <img src={photo} />;";
    assert_eq!(all(own).len(), 1, "{:?}", all(own));
}

#[test]
fn the_server_of_the_page_needs_no_grant() {
    for code in [
        "fetch('/api/users')",
        "fetch(`/api/users/${id}`)",
        "fetch('./a.json')",
    ] {
        let found = all(code);
        assert_eq!(found.len(), 1, "{code}: {found:?}");
        assert!(found[0].address.is_some() && found[0].host.is_none());
        assert_eq!(found[0].grant, None);
    }
}

fn change(before: &str, after: &str) -> Vec<Capability> {
    capabilities(before, after, "a.tsx")
}

#[test]
fn only_what_is_new_counts() {
    let before = "import a from 'a';\nfetch('https://a.dev/x');\nlocalStorage.a;\nfetch(url);\n";
    assert_eq!(change(before, before), []);
    // Moved, laid out in another way, and another path of the same host.
    let moved =
        "import a from 'a';\n\nfetch(\n  url,\n);\nlocalStorage.b;\nfetch('https://a.dev/y');\n";
    assert_eq!(change(before, moved), []);
    // The host is known. The way to it is new.
    let more = format!("{before}new WebSocket('wss://a.dev/x');\n");
    let found = change(before, &more);
    assert_eq!(found.len(), 1);
    assert_eq!(
        (found[0].name.as_str(), &found[0].grant),
        ("WebSocket", &None)
    );
    let port = format!("{before}fetch('https://a.dev:444/x');\n");
    assert_eq!(change(before, &port)[0].grant.as_deref(), Some("a.dev:444"));
    // An address that was only written down was not called.
    let named = "const home = 'https://a.dev';\n";
    let called = format!("{named}fetch(home);\n");
    assert_eq!(change(named, &called)[0].grant.as_deref(), Some("a.dev"));
}

#[test]
fn a_known_call_asks_again_when_its_address_changes() {
    let version = |url: &str| {
        format!(
            "export function A({{ id }}: any) {{\n  const base = pick({url});\n  const url = base + id;\n  return <b onClick={{() => fetch(url)}}>a</b>;\n}}\n"
        )
    };
    let (before, after) = (version("first"), version("second"));
    assert_eq!(unclear(&change(&before, &after)), [Unclear::Address]);
    assert_eq!(change(&before, &before.replace(">a<", ">b<")), []);
    // What is put into it later, and the setter of a state.
    let list = "const p = ['a'];\nfetch(p.join(sep));\n";
    let pushed = format!("{list}p.push(evil);\n");
    assert_eq!(unclear(&change(list, &pushed)), [Unclear::Address]);
    let state = "const [url, setUrl] = useState('/a');\nfetch(url);\n";
    let set = format!("{state}setUrl(evil);\n");
    assert_eq!(unclear(&change(state, &set)), [Unclear::Address]);
}

#[test]
fn a_file_that_cannot_be_read_is_not_taken_for_harmless() {
    let found = change(EMPTY, "export default () => <a");
    assert_eq!(unclear(&found), [Unclear::Unreadable]);
    let found = change("export default () => <a", "fetch('https://a.dev');");
    assert_eq!(hosts(&found), ["a.dev"]);
}

#[test]
fn style_sheets_load_files_too() {
    let sheet = |after: &str| capabilities(".a { color: red; }\n", after, "a.css");
    let found = sheet(".a {\n  color: red;\n  background: url(https://a.dev/x.png);\n}\n");
    assert_eq!(hosts(&found), ["a.dev"]);
    assert_eq!(found[0].line, 3);
    assert_eq!(hosts(&sheet("@import \"//a.dev/x.css\";")), ["a.dev"]);
    assert_eq!(
        sheet("/* url(https://a.dev) */ .a { background: url(./b.png) }"),
        []
    );
}

#[test]
fn packages_have_names_and_files_do_not() {
    for (specifier, name) in [
        ("react", Some("react")),
        ("react/jsx-runtime", Some("react")),
        ("@acme/ui/button", Some("@acme/ui")),
        ("pkg/a.css?raw", Some("pkg")),
        ("./a", None),
        ("../a", None),
        ("/a", None),
        ("@/a", None),
        ("~/a", None),
        ("#a", None),
        ("virtual:a", None),
    ] {
        assert_eq!(package_of(specifier), name, "{specifier}");
    }
}
