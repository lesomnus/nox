# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Changed

- What there is to know when a project opens is in one line above the canvas, with **Show** to open it. Before, the notices about the network and the setup file covered the upper half of the screen.
- The notice about the network says what the screen wants from each place, such as a picture, a font or data, and what is missing if it stays blocked. It counts every place that it lists.

## Fixed

- A mistake in `nox-studio.config.ts` that you save while Studio runs is told in the page, with the line, and in **Issues**. Before, only the terminal had it. Studio goes on with the last settings that worked.
- If the file of a window is gone, Studio opens the `screen` of the configuration, or else one that could be drawn. It could open one that does not run.
