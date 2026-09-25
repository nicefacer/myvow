# MyVow PHI Key Vault

Provisions the Standard Key Vault that holds the PHI KEK (the RSA key that wraps
the data-encryption keys). The application unwraps the DEK through this key at
boot; the KEK material never leaves the vault.

## Status: NOT APPLIED

`terraform validate` runs in CI. `terraform apply` waits for:
- a real Azure subscription and Entra tenant,
- the Contabo host and its static egress IP (Spec 3),
- an issued service-principal certificate for `app_sp_object_id`.

Until then the application runs with `PHI_KEK_PROVIDER=env`. Switching to the
vault is `PHI_KEK_PROVIDER=azure` plus the `PHI_KEK_AZURE_KEY_ID`,
`AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_CERTIFICATE_PATH` env
vars — no code change.

## What this corrects from the original draft

- Standard SKU, not Premium (cost).
- RBAC, not legacy access policies.
- A wrap/unwrap-only RSA key, not "RSA-HSM for row-level AES" (a category error).
- Purge protection WITHOUT a contradictory Purge permission.
- Default-deny network ACL against the Contabo static IP, with optional `deployment_ip_rules`
  to prevent runner lockout during provisioning.
- Audit logging on (off by default; required by HIPAA 164.312(b)).
- Deployer granted `Key Vault Crypto Officer` so Terraform can create the key under RBAC.
- `depends_on` on both deployer and app role assignments so the key cannot be created before its authorizing roles.
- Automated key rotation policy (`rotation_policy`) to periodically rotate the KEK.
- Explicit AzureRM provider safeguards against purging soft-deleted vaults.
