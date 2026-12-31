# Breadcrumbs

The pages above this one, as links, from the outermost.

```tsx
<PageHeader
  breadcrumb={
    <Breadcrumbs>
      <Breadcrumb href="/assets">Assets</Breadcrumb>
      <Breadcrumb href="/assets/laptops">Laptops</Breadcrumb>
    </Breadcrumbs>
  }
  title="Laptop 14 inch"
/>
```

- The title of the page says where one is, so the last one is the page above it. Where
  there is no title, add the open page without `href`. It gets `aria-current="page"`.
- `onClick` and `preventDefault` navigate with the router of an app.
- They wrap when there is no room, and a long name ends with an ellipsis.

It renders a `nav` with the name "Breadcrumb" and an ordered list. For the way back from
a detail on a phone use a button with `<Icon name="back" />` in `leading` of the
[`PageHeader`](page-header.md).
