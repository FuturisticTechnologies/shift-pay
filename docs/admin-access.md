# Admin access on hosted instances

Admin sign-in on a hosted ShiftPay instance goes through company SSO, and MFA is required.

## Setup on the instance

These steps are done on the instance, not from this repo. Record here what is verified.

1. Turn on the SSO plugin and point it at the company identity provider.
2. Set the MFA policy to require a second factor for every user with an admin role.
3. Turn off local password sign-in for admin roles.
4. Confirm each admin signs in through SSO, with MFA, and that a local password is refused.

Status: not yet verified on a hosted instance.

## Break-glass account

One account, `shiftpay_breakglass`, keeps a local password for when SSO is down. Its
password lives in the company vault and nowhere on the instance. Any sign-in with it
raises a high-severity alert, and the daily check reports it.

Use the break-glass account only when SSO itself is unavailable. Record each use in the
incident that caused it, and rotate the vault password after the use.
