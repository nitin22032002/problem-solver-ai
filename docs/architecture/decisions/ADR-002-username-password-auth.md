# ADR-002: Username/Password Authentication with Pluggable Auth Provider

- **Status:** Accepted
- **Date:** 2026-12-13

## Context

The Product Owner requested standard `username` + `password` authentication for MVP, while keeping authentication extensible so external providers (e.g., OAuth2 / OIDC) can be added later via configuration.

## Decision

1. **Primary User Identifier:** Store `username` (unique, case-insensitive normalized or citext/lower-index, required for local accounts) and optional `email` (nullable, unique when present) on `users`.
2. **Password Security:** Hash passwords using **Argon2id** (`pwdlib` / `argon2-cffi`). Never store or log plaintext passwords.
3. **Session Tokens:** Issue short-lived JWT access tokens (`15m` default) and opaque rotating refresh tokens stored as SHA-256 hashes in `refresh_tokens` (allowing revocation on logout or suspicious reuse).
4. **Provider Abstraction:** Define an `AuthProvider` interface (`LocalPasswordAuthProvider` as default via `AUTH_PROVIDER=local_password`) and a `user_identities` / external provider hook ready for future OAuth providers without breaking existing user IDs.

## Consequences

- **Positive:** Simple onboarding without requiring email delivery/SMTP in MVP; full token revocation support; clean upgrade path to OAuth2.
- **Negative:** Without email verification/SMTP in MVP, self-service password reset via email is deferred unless an admin reset or recovery flow is added.
