# Working rules

- Changes go through a branch and a pull request. Merge only when its checks pass.
- Every push to `main` deploys the public website. Add ` [skip ci]` to the merge title unless the user has asked to publish.
- To publish, run the "Deploy to GitHub Pages" workflow by hand, and only when the user asks for it.
- Run `npm test` and `npm run lint` before each pull request.
