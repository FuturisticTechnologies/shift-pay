# Admin access on hosted instances

Admin sign-in on a hosted ShiftPay instance goes through company SSO, and MFA is required.

## Setup on the instance

These steps are done on the instance, not from this repo. Record here what is verified.

1. Turn on the SSO plugin and point it at the company identity provider.
2. Set the MFA policy to require a second factor for every user with an admin role.
3. Turn off local password sign-in for admin roles.
4. Confirm each admin signs in through SSO, with MFA, and that a local password is refused.

Status: not yet verified on a hosted instance.
