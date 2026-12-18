export const modules = ['station', 'radio', 'studio', 'arcade'] as const;
export type Module = (typeof modules)[number];
export type Selection = Module | 'contact';
