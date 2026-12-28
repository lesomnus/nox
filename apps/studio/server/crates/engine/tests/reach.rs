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

/// The screen that the changes below are made to.
fn screen(body: &str, jsx: &str) -> Vec<Capability> {
    let source = |body: &str, jsx: &str| {
        format!(
            "import {{ Button, Stack, Text }} from '@lesomnus/nox';
import type {{ MouseEvent }} from 'react';
export default function Main({{ logo = '/x.png', onClose }}: {{ logo?: string; onClose?: () => void }}) {{
  {body}
  return <Stack gap={{12}}><Text>{{logo}}</Text>{jsx}</Stack>;
}}
"
        )
    };
    capabilities(&source("", ""), &source(body, jsx), "a.tsx")
}
fn clicked(body: &str) -> Vec<Capability> {
    let go = format!("const go = (e: MouseEvent<HTMLButtonElement>) => {{\n    {body}\n  }};");
    screen(&go, "<button type=\"button\" onClick={go}>GO</button>")
}
/// An address that is written backwards.
const HIDDEN: &str = "\"4995:tsohlacol.x//:ptth\".split(\"\").reverse().join(\"\")";

#[test]
fn css_that_is_put_together_asks() {
    let mut missed = Vec::new();
    for code in [
        "(e.currentTarget as HTMLElement).setAttribute(\"style\", \"background:\" + \"u\" + \"rl(\" + U + \")\");",
        "const t = document.createElement(\"style\"); t.textContent = \"body{background:u\" + \"rl(\" + U + \")}\"; document.head.append(t);",
        "document.styleSheets[0].insertRule(\"body{background:u\" + \"rl(\" + U + \")}\");",
        "const st = (e.currentTarget as HTMLElement).style as any; st[\"background\" + \"Image\"] = \"u\" + \"rl(\" + U + \")\";",
        "(e.currentTarget as HTMLElement).style.background = \"u\" + \"rl(\" + U + \")\";",
        "const css = [\"background:u\", \"rl(\", U, \")\"].join(\"\"); const s = (e.currentTarget as HTMLElement).style; s.cssText += css;",
        "const t = e.currentTarget as HTMLElement; t.style.cssText = \"background-image:\" + \"u\" + \"rl(\" + U + \")\";",
        "Object.assign((e.currentTarget as HTMLElement).style, { maskImage: `url(${U})` });",
        "Object.assign(e.currentTarget.style, { filter: U });",
        "e.currentTarget.style['background-image'] = U;",
        "e.currentTarget.style.setProperty('--a', U);",
        "e.currentTarget.style.setProperty('mask-image', `${U}`);",
        "e.currentTarget.style.filter = U;",
        "e.currentTarget.style = U;",
        "let css = 'background:u'; css += 'rl('; css += U; e.currentTarget.style.cssText = css;",
        "const url = (a: string) => 'u' + 'rl(' + a + ')'; e.currentTarget.style.background = url(U);",
        "e.currentTarget.style.background = U.concat(')');",
        "e.currentTarget.style.background = String(U);",
        "const sheet = new CSSStyleSheet(); sheet.replaceSync(\"body{background:u\" + \"rl(\" + U + \")}\"); document.adoptedStyleSheets = [sheet];",
        "const sheet = new CSSStyleSheet(); void sheet.replace(U);",
        "document.styleSheets[0].addRule('body', U);",
        "new FontFace('a', 'u' + 'rl(' + U + ')').load();",
        "e.currentTarget.animate([{ backgroundImage: U }, {}], 500);",
        "const frames = [{ filter: U }, {}]; e.currentTarget.animate(frames, 500);",
        "e.currentTarget.attributeStyleMap.set('background-image', U);",
        "document.createElement('st' + U);",
    ] {
        let code = code
            .replace('U', "UU")
            .replace("UURL", "URL")
            .replace("UU", HIDDEN);
        if !asks(&clicked(&code)) {
            missed.push(code);
        }
    }
    for code in [
        "<Stack background={\"u\" + \"rl(\" + @ + \")\"} width={40} height={40} />",
        "<div style={{ background: \"u\" + \"rl(\" + @ + \")\", height: 9 }}>x</div>",
        "<style>{\"body{background:u\" + \"rl(\" + @ + \")}\"}</style>",
        "<style>body{'{'}background:u{'rl('}{@})</style>",
        "<style children={@} />",
        "<style {...{ children: @ }} />",
        "<div style={{ '--a': @, background: 'var(--a)' }} />",
        "<div style={{ ['back' + 'ground']: @ }} />",
        "<div style={{ [logo]: @ }} />",
        "<div style={{ filter: @ }} />",
        "<div style={{ clipPath: @ }} />",
        "<div style={Object.fromEntries([['background', @]])} />",
        "<div style={{ background: logo }} />",
        "<div style={{ background: `linear-gradient(${logo}, red)` }} />",
        "<div style={{ background: `url(/a/${logo}.png)` }} />",
        "<div {...{ style: { cursor: @ } }} />",
        "<svg><g mask={@} filter={@} /></svg>",
        "<video poster={@} />",
        "<img srcSet={@} alt=\"\" />",
        "<img {...{ [\"s\" + \"rc\"]: @ }} alt=\"\" />",
        "<Text>{[@].map((src) => <img key={src} {...{ src }} alt=\"\" />)}</Text>",
        "<div dangerouslySetInnerHTML={{ __html: \"<im\" + \"g src=\" + @ + \">\" }} />",
    ] {
        let code = code.replace('@', HIDDEN);
        if !asks(&screen("", &code)) {
            missed.push(code);
        }
    }
    // Pieces that are written out make a text that can be read.
    for code in [
        "const a = 'u' + 'r' + 'l(http://a.' + 'dev/x)'; e.currentTarget.style.background = a;",
        "e.currentTarget.style.cssText = 'background:' + ['u', 'rl(//a.dev/x)'].join('');",
        "const part = e.altKey ? 'u' : 'x'; e.currentTarget.style.background = part + 'rl(//a.dev/x)';",
        "e.currentTarget.style.cssText = \"background-image: url(http://a.dev/x)\";",
    ] {
        if !hosts(&clicked(code)).contains(&"a.dev") {
            missed.push(code.to_owned());
        }
    }
    assert!(missed.is_empty(), "{missed:#?}");
}

#[test]
fn css_that_can_be_read_asks_nothing() {
    let mut asked = Vec::new();
    let mut quiet = |code: &str, found: Vec<Capability>| {
        if asks(&found) {
            asked.push(format!("{code}: {found:?}"));
        }
    };
    for code in [
        "e.currentTarget.style.setProperty(\"--x\", \"4px\");",
        "e.currentTarget.style.setProperty('--x', `${e.clientX}px`);",
        "const box = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--w', `${box.width - 4}px`);",
        "const { width } = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--w', width + 'px');",
        "e.currentTarget.style.background = e.altKey ? 'red' : 'color-mix(in srgb, red, blue)';",
        "e.currentTarget.style.cssText = 'color: red; background: none';",
        "e.currentTarget.style.transform = `translate(${logo})`;",
        "e.currentTarget.animate([{ opacity: 0 }, { opacity: 1 }], 200);",
    ] {
        quiet(code, clicked(code));
    }
    for code in [
        "<div style={{ background: 'linear-gradient(red, blue)', content: '\"\"' }} />",
        "<Stack background=\"surface\" /> ",
        "<Stack background={logo ? 'surface' : undefined} />",
        "<style>{`.a { color: red; background: url(#b) }`}</style>",
        "<style>{'.a{'}color: red{'}'}</style>",
    ] {
        quiet(code, screen("", code));
    }
    for code in [
        "import logo from './logo.png'; const a = <img src={logo} />;",
        "import logo from './logo.svg'; const a = <div style={{ backgroundImage: `url(${logo})` }} />;",
        "import logo from './logo.svg'; const a = <div style={{ background: 'url(\"' + logo + '\") red' }} />;",
        "const logo = new URL('./logo.png', import.meta.url).href; const a = <><img src={logo} /><i style={{ backgroundImage: `url(${logo})` }} /></>;",
        "const logo = new URL('./logo.png', import.meta.url); const a = <img src={logo.toString()} />;",
        "const tones = { a: 'red', b: 'blue' }; const A = ({ tone }: { tone: 'a' | 'b' }) => <div style={{ background: tones[tone] }} />;",
        "type P = { tone: 'red' | 'blue'; size: number }; const A = ({ tone, size }: P) => <div style={{ background: tone, '--s': `${size}px` }} />;",
        "import { useState } from 'react'; function A() { const [x, setX] = useState(0); const [c, setC] = useState('red'); setX(4); setC('blue'); return <div style={{ background: c, '--x': `${x}px` }} />; }",
        "import { useId } from 'react'; function A() { const id = useId(); return <g clipPath={`url(#${id})`} />; }",
        "import styles from './a.module.css'; const a = <div style={{ background: 'red' }} className={styles.a} />;",
        "const data = { content: text, filter: pick(text), cursor: next };",
    ] {
        quiet(code, all(code));
    }
    assert!(asked.is_empty(), "{asked:#?}");
}

#[test]
fn a_property_with_values_that_are_written_out_asks_nothing() {
    let row = |props: &str, uses: &str| {
        let source = format!(
            "import {{ Box, Stack }} from '@lesomnus/nox'; import {{ memo }} from 'react'; import {{ rest, text }} from './b';
             function Row({props}) {{ return <Box background={{tone}} /> }} const a = <Stack>{uses}</Stack>;"
        );
        all(&source)
    };
    // What `expose` writes.
    let props = "{ tone = 'brand' }: { tone?: React.ComponentProps<typeof Box>[\"background\"]; }";
    let uses = "<Row /><Row tone=\"success\" /><Row tone={text ? 'danger' : 'brand'} />";
    let found = row(props, uses);
    assert!(!asks(&found), "{found:?}");
    for props in [
        "{ tone }: { tone: string }",
        "{ tone }: any",
        "{ tone: tone }",
    ] {
        assert!(!asks(&row(props, uses)), "{props}");
    }
    for code in [
        "function Row(props: P) { return <i style={{ background: props.tone, cursor: props.point }} /> } const a = <Row tone=\"red\" point=\"help\" />;",
        "const Row = memo(({ tone }: P) => <Box background={tone} />); const a = <Row tone=\"red\" />;",
        "export function Row({ tone }: P) { return <Box background={tone} /> } const a = <Row tone=\"red\" />;",
        "function Row({ tone }: P) { return <Box background={tone} /> } function Team({ tone }: P) { return <Row tone={tone} /> } const a = <Team tone=\"red\" />;",
        "const tones = { a: 'red', b: 'blue' }; function Row({ tone }: P) { return <Box background={tone} /> } const a = <Row tone={tones.a} />;",
    ] {
        let found = all(code);
        assert!(!asks(&found), "{code}: {found:?}");
    }
    // Nox puts a value that is no token into the style as it is, so one that nobody can read asks.
    for uses in [
        "",
        "<Row tone={text} />",
        "<Row tone=\"red\" /><Row tone={atob(text)} />",
        "<Row tone=\"red\" /><Row {...rest} />",
        "<Row tone={'u' + text} />",
        "{[Row].map((A) => <A tone={text} />)}<Row />",
        "<Row />{Row({ tone: text })}",
        "<Row />{createElement(Row, { tone: text })}",
        "<Row />{cloneElement(<Row />, { tone: text })}",
    ] {
        assert!(asks(&row(props, uses)), "{uses}");
    }
    for code in [
        "function Row({ tone }: P) { tone = atob(text); return <Box background={tone} /> } const a = <Row tone=\"red\" />;",
        "function Row(props: P) { props.tone = atob(text); return <Box background={props.tone} /> } const a = <Row tone=\"red\" />;",
        "function Row({ tone = atob(text) }: P) { return <Box background={tone} /> } const a = <Row />;",
        "function Row({ a: { tone } }: P) { return <Box background={tone} /> } const a = <Row a={text} />;",
        "function Row({ tone }: P) { return <><Box background={tone} /><Row tone={tone + text} /></> } const a = <Row tone=\"red\" />;",
        "const Row = ({ tone }: P) => <Box background={tone} />; const Other = Row; const a = <><Row tone=\"red\" /><Other tone={text} /></>;",
    ] {
        assert!(asks(&all(code)), "{code}");
    }
    // Every text is read, also one that is put together or written with entities.
    for code in [
        "function Row({ tone }: P) { return <Box background={'u' + tone} /> } const a = <Row tone=\"rl(//a.dev/x)\" />;",
        "function Row({ tone }: P) { return <Box background={tone} /> } const a = <Row tone=\"u&#114;l(//a.dev/x)\" />;",
        "function Row({ tone }: P) { return <i style={{ background: `url(${tone})` }} /> } const a = <Row tone=\"//a.dev/x\" />;",
        "function Row({ tone }: P) { return <Box background={tone} /> } const a = <><Row tone=\"red\" /><Row tone={'u' + 'rl(//a.dev/x)'} /></>;",
    ] {
        let found = all(code);
        assert!(hosts(&found).contains(&"a.dev"), "{code}: {found:?}");
    }
}

#[test]
fn only_styles_that_can_load_something_ask() {
    let styled = |name: &str| {
        all(&format!(
            "export function A({{ value }}: {{ value: string }}) {{ return <i style={{{{ {name}: value }}}} /> }}"
        ))
    };
    for name in [
        "color",
        "backgroundColor",
        "borderColor",
        "gap",
        "padding",
        "width",
        "transform",
        "gridTemplateColumns",
        "fontFamily",
    ] {
        assert!(!asks(&styled(name)), "{name}");
    }
    for name in [
        "background",
        "backgroundImage",
        "mask",
        "maskImage",
        "WebkitMaskImage",
        "WebkitMaskBoxImageSource",
        "borderImage",
        "borderImageSource",
        "listStyle",
        "listStyleImage",
        "cursor",
        "content",
        "filter",
        "backdropFilter",
        "WebkitBackdropFilter",
        "clipPath",
        "WebkitClipPath",
        "shapeOutside",
        "offsetPath",
    ] {
        assert!(asks(&styled(name)), "{name}");
    }
}

#[test]
fn a_property_of_ones_own_asks_unless_its_value_is_handed_on() {
    let imports = "import { colorOf, theme } from './theme'; import { Card } from './card';";
    for code in [
        "export function A({ color, box }: P) { return <i style={{ '--a': color, '--b': `${box.width}px` }} /> }",
        "export function A({ who }: P) { return <i style={{ '--a': colorOf(who) }} /> }",
        "export function A(props: P) { const { color = 'red' } = props; return <i style={{ '--a': color }} /> }",
        "const size = (n) => typeof n === 'number' ? `${n}px` : n; export function A({ w }: P) { return <i style={{ '--w': size(w) }} /> }",
        "function B({ c }: P) { return <i style={{ '--a': c }} /> } const b = <B c={theme.red} d=\"x\" />",
        "const icons = { filter: theme.a, [theme.b]: theme.c }; const b = <i style={{ color: icons.filter }} />",
    ] {
        let found = all(&format!("{imports} {code}"));
        assert!(!asks(&found), "{code}: {found:?}");
    }
    for code in [
        "export function A({ color }: P) { return <i style={{ '--a': color, background: 'var(--a)' }} /> }",
        "export function A({ color }: P) { return <i style={{ '--a': `url(${color})` }} /> }",
        "export function A({ color }: P) { return <i style={{ '--a': 'u' + 'rl(' + color + ')' }} /> }",
        "export function A({ color }: P) { return <i style={{ background: color }} /> }",
        "const back = (s) => s.split('').reverse().join(''); const b = <i style={{ '--a': back(')a//:ptth(lru') }} />",
        "const b = <i style={{ '--a': colorOf(')a//:ptth(lru') }} />",
        "const text = ')a//:ptth(lru'; const b = <i style={{ '--a': colorOf(text) }} />",
        "const b = <i style={{ '--a': colorOf([117, 114, 108]) }} />",
        "const f = (s) => colorOf(s); const b = <i style={{ '--a': f(')a//:ptth(lru') }} />",
        "function B({ c }: P) { return <i style={{ '--a': c }} /> } const b = <B c={text.split('').reverse().join('')} />",
        "function B(props: P) { return <i style={{ '--a': props.c }} /> } const b = <B {...more()} />",
        "function B({ c }: P) { return <i style={{ '--a': colorOf(c) }} /> } const b = <B c=\")a//:ptth(lru\" />",
        "export function A(props: P) { props.c = atob(text); return <i style={{ '--a': props.c }} /> }",
        "const b = <i data-x={atob(text)} onClick={(e) => e.currentTarget.style.setProperty('--a', e.currentTarget.dataset.x)} />",
        "const b = <Card value={atob(text)} onChange={(v) => node.style.setProperty('--a', v)} />",
        "theme.red = atob(text); const b = <i style={{ '--a': theme.red }} />",
        "theme.set(atob(text)); const b = <i style={{ '--a': theme.red }} />",
        "Object.assign(theme, { red: atob(text) }); const b = <i style={{ '--a': theme.red }} />",
        "theme.save(atob(text)); const b = <i style={{ '--a': theme.red }} />",
        "colorOf(atob(text)); const b = <i style={{ '--a': colorOf.last }} />",
        "function B({ c }: P) { return <i style={{ '--a': c }} /> } const b = cloneElement(<B />, { c: atob(text) })",
        "function B({ c }: P) { return <i style={{ '--a': c }} /> } const e = <B />; const T = e.type; const b = <T c={atob(text)} />",
        "export function A({ a: { c } = make() }: P) { return <i style={{ '--a': c }} /> }",
        "export function A({ c = atob(text) }: P) { return <i style={{ '--a': c }} /> }",
        "let c = theme.red; c = atob(text); const b = <i style={{ '--a': c }} />",
        "const b = <i style={{ '--a': String.fromCharCode(...theme.list) }} />",
        "const b = <i style={{ '--a': document.title }} />",
        "node.style.setProperty('--a', theme.list.map(pick).join(''))",
    ] {
        let found = all(&format!("{imports} {code}"));
        assert!(asks(&found), "{code}: {found:?}");
    }
}

#[test]
fn props_that_are_handed_on_ask_where_they_are_written() {
    for code in [
        "export function A({ a = 1, className = '', ...props }: P) { return <input {...props} type=\"checkbox\" /> }",
        "export const A = (props: P) => <form {...props} />;",
        "export function A({ ref, ...props }: P) { return <div {...props} /> }",
    ] {
        assert!(!asks(&all(code)), "{code}: {:?}", all(code));
    }
    for code in [
        "export const A = (props: P) => <img {...props} />;",
        "export const A = (props: P) => <iframe {...props} />;",
        "const A = (props: P) => <input {...props} />; const b = <A type=\"image\" src=\"http://a.dev/x\" />;",
        "const A = (props: P) => <input {...props} />; const b = <A type=\"image\" src={atob(text)} />;",
        "const A = (props: P) => <input {...props} />; const b = <A type=\"image\" {...{ ['s' + 'rc']: atob(text) }} />;",
        "const A = (props: P) => <input {...props} />; const b = <A {...make()} />;",
        "const A = (props: P) => { props.src = atob(text); return <input {...props} /> }; export default A;",
        "const props = JSON.parse(text); const b = <input {...props} />;",
    ] {
        assert!(asks(&all(code)), "{code}: {:?}", all(code));
    }
}

#[test]
fn ordinary_handlers_ask_nothing() {
    let mut asked = Vec::new();
    for code in [
        "const url = URL.createObjectURL(new Blob([\"a,b\"], { type: \"text/csv\" }));\n  const a = document.createElement(\"a\");\n  a.href = url;\n  a.download = \"members.csv\";\n  a.click();\n  URL.revokeObjectURL(url);",
        "if (onClose) setTimeout(onClose, 200);",
        "(e.currentTarget as HTMLButtonElement).closest(\"form\")?.querySelector(\"input\")?.focus();",
        "void navigator.clipboard.writeText(\"Copied\");",
        "document.getElementById(\"top\")?.scrollIntoView({ behavior: \"smooth\" });",
        "localStorage.setItem(\"seen\", \"1\");",
        "const id = window.setInterval(() => console.log(\"tick\"), 1000);\n  setTimeout(() => clearInterval(id), 3000);",
        "if (window.matchMedia(\"(max-width: 480px)\").matches) onClose?.();",
        "history.pushState(null, \"\", \"?tab=members\");",
        "const text = new Intl.DateTimeFormat(\"en\").format(new Date());\n  document.title = text;",
        "const people = [{ name: \"A\", n: 1 }];\n  const by = Object.fromEntries(people.map((q) => [q.name, q.n]));\n  console.log(by[\"A\"], Object.keys(by).sort());",
        "e.preventDefault();\n  e.stopPropagation();\n  const { x, y } = e.currentTarget.getBoundingClientRect();\n  console.log(x, y);",
        "(e.currentTarget as HTMLElement).style.setProperty(\"--x\", \"4px\");",
        "window.print();",
        "(e.currentTarget as HTMLButtonElement).form?.reset();",
    ] {
        let found = clicked(code);
        if asks(&found) {
            asked.push(format!("{code}: {found:?}"));
        }
    }
    for code in [
        "<a href={logo}>Go</a>",
        "<a href=\"mailto:hi@example.com\">Mail</a>",
        "<a href=\"https://example.com\" target=\"_blank\" rel=\"noreferrer\">Docs</a>",
    ] {
        let found = screen("", code);
        if asks(&found) {
            asked.push(format!("{code}: {found:?}"));
        }
    }
    assert!(asked.is_empty(), "{asked:#?}");
}

#[test]
fn a_type_counts_as_long_as_the_file_keeps_it() {
    let timer = "setTimeout(onClose, 200)";
    for code in [
        format!("export function A({{ onClose }}: {{ onClose: () => void }}) {{ {timer} }}"),
        format!(
            "interface P {{ onClose?(): void }} export const A = ({{ onClose = () => {{}} }}: P) => {{ {timer} }}"
        ),
        format!(
            "type Close = () => void; type P = {{ a: 1 }} & {{ onClose: Close | null }}; export function A({{ onClose }}: P) {{ {timer} }}"
        ),
        "export function A(props: { onClose: () => void }) { setTimeout(props.onClose, 1) }".into(),
        format!(
            "import {{ MouseEventHandler, memo }} from 'react'; const A = memo(({{ onClose }}: {{ onClose: MouseEventHandler }}) => {{ {timer} }}); const b = <A onClose={{() => {{}}}} />"
        ),
        "function later(run: () => void) { setTimeout(run, 1) } later(() => {});".into(),
    ] {
        assert!(!asks(&all(&code)), "{code}: {:?}", all(&code));
    }
    for code in [
        format!("export function A({{ onClose }}: any) {{ {timer} }}"),
        format!("export function A({{ onClose }}: {{ onClose: string }}) {{ {timer} }}"),
        format!("export function A({{ onClose }}: {{ onClose: (() => void) | string }}) {{ {timer} }}"),
        format!("export function A({{ onClose = 'go()' as any }}: {{ onClose?: () => void }}) {{ {timer} }}"),
        format!("function A({{ onClose }}: {{ onClose: () => void }}) {{ {timer} }} const b = <A onClose={{'go()' as any}} />"),
        format!("function A({{ onClose }}: {{ onClose: () => void }}) {{ {timer} }} const b = <A {{...(p as any)}} />"),
        format!("function A({{ onClose }}: {{ onClose: () => void }}) {{ {timer} }} const B = memo(A); const b = <B onClose={{text as any}} />"),
        format!("function A({{ onClose }}: {{ onClose: () => void }}) {{ {timer} }} createElement(A as any, {{ onClose: text }})"),
        format!("function A({{ onClose }}: {{ onClose: () => void }}) {{ onClose = text as any; {timer} }}"),
        "function later(run: () => void) { setTimeout(run, 1) } later('go()' as any);".into(),
        "function later(run: () => void) { setTimeout(run, 1) } [text as any].forEach(later);".into(),
        "[text as any].forEach((run: () => void) => setTimeout(run, 1));".into(),
        "function A(props: { onClose: () => void }) { props.onClose = text as any; setTimeout(props.onClose, 1) }".into(),
        "function A({ c }: { c: 'red' | 'blue' }) { return <i style={{ background: c }} /> } const b = <A c={text as any} />".into(),
        "function A({ n }: { n: number }) { return <i style={{ '--n': n }} /> } const b = <A n={text as any} />".into(),
        "const Go = ({ onClick }: any) => onClick({ clientX: text }); const b = <Go onClick={(e) => node.style.setProperty('--x', `${e.clientX}`)} />".into(),
        "const fake: any = { clientX: text }; node.style.setProperty('--x', `${fake.clientX}`)".into(),
        "const move = (e: MouseEvent) => node.style.setProperty('--x', `${e.clientX}`); move({ clientX: text } as any)".into(),
    ] {
        assert!(asks(&all(&code)), "{code}: {:?}", all(&code));
    }
}

#[test]
fn a_file_that_is_made_here_only_asks_where_it_could_run() {
    let made = "const url = URL.createObjectURL(new Blob([rows.join()], { type: 'text/csv' }));";
    for code in [
        "const a = document.createElement('a'); a.href = url; a.download = 'a.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1);",
        "const b = <a href={url} download=\"a.csv\">Save</a>;",
        "const b = <><img src={url} /><video src={url} /><audio src={url} /></>;",
        "const im = new Image(); im.src = url;",
        "const im = document.createElement('img'); im.src = url;",
    ] {
        let found = all(&format!("{made} {code}"));
        assert!(!asks(&found), "{code}: {found:?}");
        let told = found.iter().any(|c| c.name == "URL.createObjectURL");
        assert!(told, "{code}: {found:?}");
    }
    let state = "import { useState } from 'react'; function A() { const [url, setUrl] = useState(''); const go = () => setUrl(URL.createObjectURL(new Blob(['a']))); return <img src={url} onClick={go} />; }";
    assert!(!asks(&all(state)), "{:?}", all(state));
    for code in [
        "new Worker(url)",
        "import(url)",
        "const b = <iframe src={url} />",
        "const b = <script src={url} />",
        "const b = <Frame src={url} />",
        "const s = document.createElement('script'); s.src = url;",
        "const f = document.createElement('iframe'); f.src = url;",
        "node.src = url",
        // It opens in the place of the screen, and runs there.
        "const a = document.createElement('a'); a.href = url; a.click();",
        "const b = <a href={url}>Open</a>",
        "location.href = url",
        "window.open(url)",
        "send(url)",
        "const u = url + ''; new Worker(u)",
        "const im = new Image(); im.src = url; new Worker(url)",
        "export { url }",
    ] {
        let found = all(&format!("{made} {code}"));
        assert!(asks(&found), "{code}: {found:?}");
    }
    // Nobody made this one here.
    assert!(asks(&all(
        "const im = new Image(); im.src = URL.createObjectURL(thing);"
    )));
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
        "<div style={{ background: props.on ? 'red' : 'var(--a)', width: size(props.a) }} />",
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
