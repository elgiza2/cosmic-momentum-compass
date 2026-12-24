# Frontdesk fix package (complete static site, ready to deploy — NOT published)
Source found: ~/workspace/goals/goal-13/files/hospitality-demo/index.html is byte-identical
to live frontdesk.ceyo.si/ (45,404 bytes, diff SAME).
This folder: index.html (same + favicon links + canonical + footer Privacy/Terms links),
privacy/index.html, terms/index.html (honest demo-labelled, $499 setup + $249/month,
hello@ceyo.si), favicon.png (official ~/workspace/ceyo-launch/ceyo-icon-official.png,
copied unchanged) + favicon.ico generated from it.
Publish route: redeploy this folder to the existing Vercel project serving
frontdesk.ceyo.si (static, Server: Vercel live; project name needs dashboard check).
Verify after: curl -o /dev/null -w "%{http_code}" https://frontdesk.ceyo.si/privacy /terms /favicon.ico  # expect 200 200 200
