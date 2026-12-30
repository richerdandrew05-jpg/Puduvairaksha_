RAKSHA CONNECT — PUDUCHERRY NEW YEAR 2027
GITHUB PAGES EDITION

WHAT THIS VERSION IS
This edition is prepared for GitHub Pages static hosting. GitHub Pages publishes the files in the project root using the GitHub Actions workflow in .github/workflows/pages.yml.

The website uses HTML, CSS, JavaScript and the bundled JSON data. It does not need Python to run after deployment.

FEATURES KEPT
- Home page and Ami guide
- Language selection
- Parking locations, photographs already included in the project, maps, QR codes and directions
- Shuttle routes
- Do's and Don'ts
- Public facilities
- Traffic plan information
- Emergency contacts and safety guidance
- Browser-side saved parking choice
- PWA installation and offline caching (after the site has been opened online and cached)

REMOVED
- Staff username/password login interface
- Posters page and poster navigation
- Staff-only parking status/photo management controls

IMPORTANT STATIC-HOSTING LIMITATIONS
GitHub Pages cannot run the Python server or write to the project's SQLite database. Therefore this edition does not provide:
- Live parking status updates from staff
- Uploading new parking photographs to a server
- Submitting safety reports to a central database
- Central report tracking or staff dispatch
- Creating, editing or deleting announcements through a staff dashboard

The safety section provides emergency contacts and direct-help guidance. It clearly tells visitors that this static edition cannot submit incident reports. In an emergency, visitors should call 112 or contact the nearest official help desk. Do not describe this site as connected to police dispatch.

DEPLOY TO GITHUB PAGES
1. Create a GitHub repository for Puduvai Raksha.
2. Upload/push the contents of this project to the repository's main branch. Keep the folder layout and .github/workflows/pages.yml unchanged.
3. In the repository, open Settings > Pages.
4. Under Build and deployment, choose GitHub Actions as the source.
5. Open the Actions tab and wait for "Deploy Puduvai Raksha to GitHub Pages" to finish successfully.
6. GitHub will show the published website URL in Settings > Pages.

The workflow publishes the project root. The Python backend and Android APK from the original package are intentionally excluded from this GitHub Pages edition.

UPDATE THE WEBSITE
Edit the files in the project root and push the changes to the main branch. GitHub Actions will automatically publish the new version.

LOCAL PREVIEW
You can preview the static website using VS Code Live Server by opening index.html, or run this command from the project root:
  python -m http.server 8000
Then open:
  http://localhost:8000

CUSTOM DOMAIN
After purchasing your domain, open Settings > Pages > Custom domain and enter your domain. Configure the DNS records exactly as GitHub Pages instructs for your repository. Do not copy DNS values from an unrelated tutorial.

PROJECT FILES
index.html, assets/, js/, data/  Static website published by GitHub Pages
.github/workflows/pages.yml   Automatic GitHub Pages deployment workflow

CONTENT AND SAFETY NOTICE
The bundled information is reference content from the supplied project. Confirm current parking arrangements, road closures, shuttle schedules, helpline numbers and official approvals with the relevant authorities before public use. Any item marked pending or unconfirmed must not be presented as approved or live.


GITHUB PAGES PATH FIX (v5)
- The app detects the GitHub Pages project hostname and uses /Puduvai_Raksha/ as its asset base.
- On a custom domain it uses /, so the same files remain compatible with root hosting.
- 404.html mirrors the app shell so direct route links and page reloads work on GitHub Pages.
- Internal navigation is prefixed with the deployment base path.
