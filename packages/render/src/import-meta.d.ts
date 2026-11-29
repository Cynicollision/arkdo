// The one part of Vite's `import.meta` the renderer's tests use. The package's type check has no Vite or DOM types
// (03-conventions.md), so this declares it rather than pulling in `vite/client`.
interface ImportMeta {
    glob<T>(pattern: string, options: { query: string; import: string; eager: true }): Record<string, T>;
}
