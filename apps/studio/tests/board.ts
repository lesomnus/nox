/** A small screen with two containers, for tests that arrange several layers. */
export const line = (text: string, props = "") =>
  `        <Text${props}>${text}</Text>\n`;
export const board = (
  list = line("Alpha", ' size="sm"') + line("Beta") + line("Gamma"),
  box = line("Delta"),
  names = "Box, Stack, Text",
) => `import { ${names} } from "@lesomnus/nox";
export default function Board() {
  return (
    <Stack gap={20} padding={20} width={400}>
      <Stack gap={8}>
${list}      </Stack>
      <Box padding={16}>
${box}      </Box>
    </Stack>
  );
}
`;
// n0 is the outer Stack, n1 the inner one with n2 to n4, n5 the Box and n6 its Text.
export const alpha = line("Alpha", ' size="sm"');
