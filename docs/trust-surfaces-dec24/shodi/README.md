# Shodi H1 fix
Finding corrected: the `${ar()?"أهلاً. أنا شودى.":"Hi. I'm Shodi."}` text is NOT rendered
as visible text — it is inside a JS template literal in renderNames() (live index.html
line 312), so browsers render the correct H1 after sign-in. The real defect: raw HTML
has NO static <h1> at all (verified: 0 h1 outside <script>), so crawlers/no-JS/first
paint get no heading; the landing is effectively invisible as content.
Fix in this folder: index.html = live file (curl 2026-12-24, 85,069 bytes) + static
fallback <main><h1>Hi. I'm Shodi.</h1> + Arabic line inside #app; JS replaces #app
innerHTML on boot, so signed-in flow is unchanged. Verified locally: exactly 1 h1
outside <script> after fix.
Source note: the exact live source was NOT found in workspace (your_files/shodi-landing-ceyo-preview/index.html is a different 10,960-byte preview). Apply the same
fallback block to the real source / to the expanded 15-section landing that was
blocked by the Vercel daily limit Dec 23 and scheduled Dec 24 (~15:45 Cairo) to
replace shodi.ceyo.si root while s.ceyo.si keeps the app — do not overwrite that
landing with this app file. Publish route: the Vercel project serving shodi.ceyo.si
(project name needs browser/dashboard check; not verified here). NOT published.
