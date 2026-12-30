import type { ComponentInfo } from "./component";
import type { catalogData } from "./data";
import {
  catalogVersion,
  componentNames,
  components,
  containers,
  insertable,
  nameAttribute,
  palette,
  type ComponentName,
} from "./index";
import { styled as looks } from "./html";
import type { PaletteItem } from "./palette";

/** The content of `catalog.json`. */
export type CatalogData = ReturnType<typeof catalogData> & { version?: string };

/**
 * Replaces the catalog by the one of another version of Nox, for a page that shows only that.
 * What only this version describes, such as slots, stays for the components that both have.
 */
export function adoptCatalog(data: CatalogData) {
  const all = components as Record<string, ComponentInfo>;
  const names = componentNames as string[];
  const items = palette as PaletteItem[];
  const theirs = new Set(data.components.map((c) => c.name as string));
  for (const component of data.components) {
    const { name, container, open, text, styled, fields } = component;
    const props = Object.fromEntries(
      fields.flatMap(({ name, ...field }) => [
        ...(styled && name === nameAttribute ? Object.entries(looks) : []),
        [name, field],
      ]),
    ) as ComponentInfo["props"];
    if (all[name]) {
      all[name] = { ...all[name], props };
      continue;
    }
    const accepts = open || container ? ("any" as const) : ["text" as const];
    all[name] = {
      id: `nox.${name}`,
      name,
      from: "@lesomnus/nox",
      category: "Data",
      since: catalogVersion,
      slots: open || container || text ? { children: { accepts } } : {},
      bindings: component.bindings ?? {},
      events: component.events ?? {},
      omitted: component.omitted ?? [],
      props,
    } as unknown as ComponentInfo;
    names.push(name);
    if (container) (containers as ComponentName[]).push(name);
    const preset = data.presets.find((p) => p.name === name);
    if (preset)
      items.push({
        id: `nox.${name}`,
        label: name.replace(/([a-z])([A-Z])/g, "$1 $2"),
        component: name as ComponentName,
        category: "Data",
        snippet: (tag: string) => preset.template.replaceAll("{tag}", tag),
      } as PaletteItem);
  }
  for (const list of [names, containers as string[]])
    list.splice(0, list.length, ...list.filter((name) => theirs.has(name)));
  for (const name of Object.keys(all)) if (!theirs.has(name)) delete all[name];
  // Its presets, because ours can use a property or a component that it does not have.
  const offered = items.flatMap((item): PaletteItem[] => {
    const isOwn = all[item.component]?.id === item.id;
    const preset =
      data.presets.find((p) => p.name === item.id) ??
      (isOwn && data.presets.find((p) => p.name === item.component));
    if (!preset) return [];
    const { template, starter } = preset;
    const { starter: _, ...rest } = item;
    const snippet = (tag: string) => template.replaceAll("{tag}", tag);
    return [{ ...rest, snippet, ...(starter && { starter }) }];
  });
  items.splice(0, items.length, ...offered);
  const tags = new Set(
    (data.html?.tags ?? []).flatMap((t) => (t.template ? [t.name] : [])),
  );
  insertable.splice(
    0,
    insertable.length,
    ...insertable.filter((tag) => tags.has(tag)),
  );
}
