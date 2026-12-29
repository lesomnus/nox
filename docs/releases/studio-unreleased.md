# Nox Studio, not released yet

What comes after the last tag. Move it into the notes of the next version.

## Fixed

- What you insert goes into a component of another file right after that component got its content as a property. Studio reads from the source what a component takes, also after a change in the Code panel or in another program, and no longer waits for the types of the app. The inspector has the new properties at once as well, and loses those that are gone.
- If only the types of the app can tell what a component takes and they are being read again, an insert waits for them for up to five seconds, and the status bar says so. It went next to the component before.
