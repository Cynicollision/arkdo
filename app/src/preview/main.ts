/**
 * The renderer's preview, a page for the dev server only (`npm run dev:web`, then /preview.html). It shows a
 * document as `@arkdo/render` renders it, with the document styles, to compare with GitHub. The app's build has
 * only index.html as its entry, so this page never ships. The document view (M01 T4) takes its place.
 */
import { mount } from 'svelte';
import '../app.css';
import Preview from './Preview.svelte';

const target = document.getElementById('preview');
if (!target) throw new Error('preview.html has no #preview element');
mount(Preview, { target });
