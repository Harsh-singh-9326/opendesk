# Contributing to OpenDesk

Thank you for contributing to **OpenDesk**, an open-source, local-first, enterprise-grade office suite licensed under **Apache-2.0**.

## Core Engineering Principles
1. **Local-First & Privacy-First:** Core document editing (Word, Excel, Presentation, PDF) must always work 100% offline with zero mandatory accounts, zero ads, and zero opt-out telemetry.
2. **Real Features Only:** Never add placeholder buttons or fake flows. Every UI control must map to a tested backend or engine capability.
3. **Accessibility (WCAG 2.2 AA) & Internationalization:** All new UI controls must include semantic ARIA attributes, visible `:focus-visible` states, keyboard navigation, and translation entries (`en`, `hi`, `ar` RTL).
4. **License & Trademark Compliance:** All third-party dependencies must be compatible with `Apache-2.0`. Never commit proprietary WPS, Microsoft, or ArtCraft logos/assets.

## Development Workflow
```bash
# Run automated unit, roundtrip, and Phase 1A verification tests
npm test
node --test tests/phase1a.test.js

# Verify license compliance policy
npm run verify:licenses
```

## Pull Request Checklist
- [ ] All automated tests pass (`npm test` and `tests/phase1a.test.js`).
- [ ] New UI strings added to `I18N` (`en`, `hi`, `ar`) and verified in both Light and High-Contrast themes.
- [ ] No hardcoded secrets, external tracking scripts, or mandatory paid APIs introduced.
- [ ] Changes documented clearly in the PR description.
