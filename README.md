# Veridica

Static site for Veridica — MLR claim checks grounded in the FDA label.

Two pages, Tailwind via CDN, no build step:

- `index.html` — hero, about, an animated "see it work" walkthrough, a medical-education strategy section, and contact.
- `sample-report.html` — a sample claim-substantiation report: five draft claims checked against the FDA label, each with a verdict, verbatim evidence linked to the source page, a recommended action, and the audit method.

## Grounding

Every claim in the sample report is checked against the public FDA Prescribing Information for REZDIFFRA (resmetirom). Each piece of evidence links to the exact page of the official label. Built from public-domain FDA data only — no PHI, no proprietary information. This supports medical/legal/regulatory review; it does not replace it.

## Preview locally

```bash
python3 -m http.server 8777
# open http://127.0.0.1:8777/
```

## Deploy

Served via GitHub Pages from the `main` branch, root.
