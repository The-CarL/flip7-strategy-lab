# Flip 7 Strategy Lab engineering

## Browser release

The app provides paired bot tournaments, seeded bot replay inspection, aggregated Flip Three decisions, and printable tabletop rules. It uses the existing TypeScript engine and exported models. Simulation work runs in a Web Worker and has no account, database, or server-compute requirement.

Build with `npm ci` and `npm run web:build`. The static release is `dist/`. Running behind HTTP or HTTPS lets the browser load the worker, trained models, and published benchmark JSON. Use `npm run check` and `npm test` for source verification. A browser check should exercise a full tournament, replay to a winning seat, switch the decision cohort, and open the printable rules. Verify at phone and desktop widths.

## Hosting

The public hostname is `flip7.carloperottino.com`. The deployment uses a dedicated Vercel project and a single app-specific record in the existing Route 53 zone. Forge lists the app through a PR in [The-CarL/carloperottino-forge](https://github.com/The-CarL/carloperottino-forge). Source and release history belong to this repository. Provider IDs and operation records belong in the private project inventory.

Deploy the tested static output from the intended source revision. Verify the HTTPS page, static worker and data files, and a simulated match from the public address before describing the site as live.
