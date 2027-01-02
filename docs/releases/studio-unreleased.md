# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

- **`nox-studio mcp --project-config <file>`** finds a Studio that was started with `--config <file>`. Before, the adapter looked in another directory. If it finds no Studio, it now says where it looked.
- **`nox-studio --version`** prints the version of Studio and that of the app's Nox. At the start, Studio says in the terminal and in Issues if they are not from the same release.
- **`--port`** takes what `port` in the configuration takes, from 0 to 65535, and says so for anything else. 0 is any free port, now in the configuration as well. Before, it was 5173 or the next free one, where the app itself usually runs.
