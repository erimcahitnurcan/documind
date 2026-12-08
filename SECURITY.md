# Security Policy

## Supported versions

Only the latest release on the `main` branch receives fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Report them privately through GitHub:
**Security → Advisories → Report a vulnerability** in this repository
([private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)).

Please include:

- what an attacker can do, and under which conditions;
- steps to reproduce (a request, a crafted PDF, …);
- the version or commit you tested.

You can expect a first answer within a week. Fixes are released as soon as
possible, and reporters are credited unless they prefer otherwise.

## Scope and threat model

DocuMind is a **single-user app without login, meant to run on your own
machine**. It only answers requests for `localhost`, `127.0.0.1`, `[::1]` and
hosts listed in `ALLOWED_HOSTS`, and rejects cross-site `POST`/`DELETE`
requests. See the Security section of the [README](README.md) for details.

In scope, for example:

- reading, changing or deleting documents from another website or origin
  (CSRF, DNS rebinding, clickjacking, XSS);
- path traversal or code execution through uploaded files;
- prompt injection that makes DocuMind leak data or act beyond answering
  in plain text;
- secrets (API keys) reaching the browser, logs or the Docker image.

Out of scope:

- anyone who can reach the server directly when it was deliberately exposed
  to a network without an authenticating reverse proxy (see README);
- the AI model giving a wrong or misleading answer: answers can contain
  mistakes and cite pages so they can be checked.
