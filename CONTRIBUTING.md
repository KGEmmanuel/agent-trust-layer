# Contributing

Contributions in English or French are welcome.

## Commenting on the specification

1. Open an issue with the "Comment on a clause" template.
2. Cite the designation of the draft (for example ATL-0001/D0.2) and the clause number.
3. Say what is wrong or missing, and propose replacement text when you can.

One issue per point. Editorial remarks (typos, wording) may be grouped.

## Changing the specification

The normative text lives in `spec/src/en.js` and `spec/src/fr.js`. A change to one language must come with the same change in the other; a pull request that changes a single language will be asked to complete the other. Say in the pull request if you need help with the translation.

A change is accepted when:

- it does not contradict a design principle of clause 4.4 (P1 to P8);
- it states which clause, table and annex it touches;
- for a normative change, it explains the effect on existing conformance classes (clause 11).

Substantive changes stay open for at least 14 days so that others can object.

## Code

The reference code is in `reference/` (Node.js 22 or later, no dependency). Run `npm test` there. Every change comes with tests, and every verification rule of clause 8 is covered by a test vector; a new rule comes with a vector that fails without it.

## Sign-off

Every commit must be signed off under the [Developer Certificate of Origin 1.1](licenses/DCO-1.1.txt):

```
git commit -s
```

This adds a `Signed-off-by:` line stating that you have the right to submit the work under the project's licences. The project does not ask for copyright assignment.

## Licences of contributions

- Code is contributed under the Apache License 2.0.
- Specification text and figures are contributed under CC BY 4.0.
- By contributing to the specification you also make the patent commitment described in [PATENTS.md](PATENTS.md).

## Conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
