# Renovate pull requests

A page that lists the open pull requests of Renovate in the NethServer and nethesis
organizations on GitHub, oldest first, with filters you can configure.

https://andre8244.github.io/renovate-neth-prs/

## What it does

- Reads the open pull requests from the GitHub search API, directly from the browser. Without a
  token, only public repositories are listed.
- Hides the repositories and the title words of your settings. Settings stay in your browser
  (`localStorage`); **Settings › Copy link** shares them with a colleague, who can save them.
- Groups the pull requests of the same update, such as one dependency bumped in every module.
- Hides single pull requests from the menu of a row, or every pull request of an update from
  the menu of its group, with **Group by update** on: they show again when Renovate moves
  them to a new version. A toast with **Undo** follows each hide, and excluding a
  repository. The **Visibility** filter lists them, to unhide them. Hidden pull requests
  stay in your browser, never in shared links.
- Refreshes every 15 minutes while the page is visible, and keeps the last result for the next
  visit.

Without a token, GitHub allows 10 searches a minute for each IP address, shared by everyone
behind the same office network. One refresh takes one search for every 100 pull requests.

## GitHub token

In **Settings › GitHub token** you can paste a personal access token (classic) with only the
`repo` and `workflow` scopes; give it a short expiration. GitHub merges a pull request that
changes a file in `.github/workflows`, such as an action update, only with `workflow`. With
the token, the page:

- lists the pull requests of private repositories too, and allows 30 searches a minute;
- merges the pull requests of one update, like
  [merge-similar-renovate-prs](https://github.com/andre8244/merge-similar-renovate-prs): the
  **Merge** button of a group, or the **Merge** button of a row, which merges the similar pull
  requests or only that one. Pull requests whose checks pass are approved when they wait for a
  review, squash merged and their branch deleted; branches behind their base branch are
  updated, to merge at a later run.

The token stays in `sessionStorage`: it is gone when the tab closes, and shared links never
include it. The published page has a Content Security Policy that lets it send requests only to
`api.github.com` and run only its own scripts.

## Development

Built with Vue 3, Vite, Tailwind CSS and [@nethesis/vue-components](https://github.com/nethesis/vue-components),
following the [Nebula Design System](https://nethesis.github.io/nebula-design-system/).

```sh
npm ci
npm run dev       # http://localhost:5173
npm test          # unit tests of filters, grouping, settings, hiding and merge states
npm run build     # type-check and build to dist/
```

Every push to `main` builds the page and publishes it on GitHub Pages
(`.github/workflows/pages.yml`).
