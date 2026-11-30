# Flip 7 Strategy Lab engineering

## Browser release

The home page lets you choose a bot strategy to follow and configure each opponent before watching a match. It also provides paired tournaments and aggregated Flip Three decisions. The physical-table coach stores just its visible card selections and rule in browser storage. The strategy blog explains the 17 policies, targeting variants, and benchmark results. It uses the existing TypeScript engine and exported models. Simulation work runs in a Web Worker and has no account, database, or server-compute requirement.

Build with `npm ci` and `npm run web:build`. The static release is `dist/`. Running behind HTTP or HTTPS lets the browser load the worker, trained models, and published benchmark JSON. Use `npm run check` and `npm test` for source verification. A browser check should exercise matchup setup, the replay through the winner, the coach through a reload and new-round reset, the blog, and the paired tournament. Verify at phone and desktop widths.

## Hosting

The public hostname is `flip7.carloperottino.com`. The deployment uses a dedicated Vercel project and a single app-specific record in the existing Route 53 zone. Forge lists the app through a PR in [The-CarL/carloperottino-forge](https://github.com/The-CarL/carloperottino-forge). Source and release history belong to this repository. Provider IDs and operation records belong in the private project inventory.

### Git-backed releases

The **Flip 7 web checks** job installs the lockfile, runs the tests and TypeScript check, and builds the static site on Node 26, matching Vercel. It runs on pull requests targeting `main` and on pushes to `main`. Require this check on `main` before merging.

The Vercel Git connection uses `main` for production. Work on pull-request branches gets a protected preview. Verify the preview before merging. For production verification, record the Vercel deployment ID and its linked GitHub commit in the private release inventory, then check the public page, worker and data files, and a simulated match.
