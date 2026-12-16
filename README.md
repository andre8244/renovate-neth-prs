# Renovate pull requests

A page that lists the open pull requests of Renovate in the NethServer and nethesis
organizations on GitHub, oldest first, with filters you can configure.

https://andre8244.github.io/renovate-neth-prs/

## What it does

- Reads the open pull requests from the GitHub search API, directly from the browser, without
  signing in: only public repositories are listed.
- Hides the repositories and the title words of your settings. Settings stay in your browser
  (`localStorage`); **Settings › Copy link** shares them with a colleague, who can save them.
- Groups the pull requests of the same update, such as one dependency bumped in every module.
- Refreshes every 15 minutes while the page is visible, and keeps the last result for the next
  visit.

Without signing in, GitHub allows 10 searches a minute for each IP address, shared by everyone
behind the same office network. One refresh takes one search for every 100 pull requests.

## Development

Built with Vue 3, Vite, Tailwind CSS and [@nethesis/vue-components](https://github.com/nethesis/vue-components),
following the [Nebula Design System](https://nethesis.github.io/nebula-design-system/).

```sh
npm ci
npm run dev       # http://localhost:5173
npm test          # unit tests of filters, grouping and settings
npm run build     # type-check and build to dist/
```

Every push to `main` builds the page and publishes it on GitHub Pages
(`.github/workflows/pages.yml`).
