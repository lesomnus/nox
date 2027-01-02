# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

- **`nox-studio mcp --project-config <file>`** finds a Studio that was started with `--config <file>`. Before, the adapter looked in another directory. If it finds no Studio, it now says where it looked.
- **`nox-studio --version`** prints the version of Studio and that of the app's Nox. At the start, Studio says in the terminal and in Issues if they are not from the same release.
- **`--port`** takes what `port` in the configuration takes, from 1 to 65535. Before, `--port 0` took any free port. Leave it out for 6010, or the next free one.
