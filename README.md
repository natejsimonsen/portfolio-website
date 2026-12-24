# natejsimonsen.com

A small static site: one page about me, plus a blog built from Markdown.

## Write a post

Add a `.md` file to `posts/` and push to `main` (or use "Add file → Upload files" on GitHub). The site rebuilds and the post appears in the list and the feed.

Front matter is optional:

```md
---
title: My post
date: 2026-11-18
description: One line for the list and link previews.
draft: true
---
```

Without it, the title comes from the first `# heading` (or the file name), the date from a `2026-11-18-` file name prefix (or the file's first commit), and the description from the first paragraph. Drafts only show up locally.

Put images in `public/img/` and link them as `/img/name.png`.

## Edit the rest

- `content/site.json`: name, tagline, projects, contact links.
- `content/about.md`: the About section.
- `src/style.css`: colors and type. Light and dark follow the system setting; the header toggle overrides it.
- `src/scene.js`: the 3D picture behind every page (plain WebGL). Mist, how soft it goes behind text, the sun or moon, and camera movement are set here.
- `tools/garden.py`: the Blender scene behind it: stones, raked sand, light and cameras.
- `src/art.mjs`: the red seal.

## Run it

`npm install`, then `npm run dev` for a preview at http://localhost:4321 that rebuilds on save.

## Change the 3D scene

The garden is modelled and lit in Blender, then saved as pictures and a small shape file in `public/scene`. The page projects the pictures onto the shapes, so it looks like a full render but moves with real depth. A visitor downloads about 240-490 KB, and only for the theme in use.

1. Download these models from Poly Haven as 4K `.blend` files, each in a folder of its own name: `boulder_01`, `rock_07`, `namaqualand_boulder_03`, `namaqualand_boulder_04`, `namaqualand_boulder_05`.
2. Edit `tools/garden.py`.
3. Run `tools/render.sh <models folder> <work folder>` (about 5 minutes on an M4 Pro). Add `0.5 48` for a quick draft.

## Credits

The stones are scans from [Poly Haven](https://polyhaven.com), released under CC0 (public domain).
