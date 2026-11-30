# Why Flip 7 Lab uses Vercel

Flip 7 Lab ships as a static site. A Web Worker runs bot matches and tournaments on the visitor’s device using bundled models. Replays play in the browser, and the tabletop coach saves the current hand and selected rule in browser storage. The strategy blog and published results ship with the site. A static host can serve the entire app without running simulations or storing player data.

Vercel Hobby serves the site at `flip7.carloperottino.com` within the plan’s limits. A CNAME in the existing Route 53 zone points the subdomain to Vercel. The first release was uploaded as a tested, prebuilt bundle. The existing Vercel project is now linked to this GitHub repository, with `main` configured for production and protected preview deployments for pull requests. [Engineering and release notes](../ENGINEERING.md)

Skyjo Strategy Lab has a human-versus-bots online table. Its server validates moves, keeps hidden cards private and saves matches for players to resume. AWS hosts the Skyjo site, game service and database together. [Skyjo hosting guide](https://github.com/The-CarL/skyjo-strategy-lab/blob/main/infra/README.md)
