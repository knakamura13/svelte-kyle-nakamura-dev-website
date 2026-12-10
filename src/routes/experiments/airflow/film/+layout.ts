/** The offline render mode's page (`film/`) is a bare window for a script to draw into: no shell, nothing server-rendered. */
export const load = () => ({ immersive: true });
export const ssr = false;
export const prerender = false;
