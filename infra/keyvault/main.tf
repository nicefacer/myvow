data "azurerm_client_config" "current" {}

# Standard SKU, per the approved cost decision (~$0.03/mo). Not Premium: this
# workload needs a software-protected wrapping key, not an HSM.
resource "azurerm_key_vault" "crypto_vault" {
  name                       = var.vault_name
  location                   = var.location
  resource_group_name        = var.resource_group_name
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  soft_delete_retention_days = 90

  # Prevents destroying a key that still seals live DEKs. No "Purge" permission
  # is granted anywhere -- purge protection and a Purge grant contradict each
  # other, which the configuration that motivated this spec did.
  purge_protection_enabled = true

  # RBAC, not the legacy access_policy block. Role assignments below.
  enable_rbac_authorization = true

  # Default-deny. Reachable from the Contabo host's static IP and any explicitly
  # allowed deployment/CI runner IPs during provisioning.
  public_network_access_enabled = true
  network_acls {
    bypass         = "AzureServices"
    default_action = "Deny"
    ip_rules       = distinct(compact(concat([var.contabo_egress_cidr], var.deployment_ip_rules)))
  }
}

# The deployer running terraform apply: needs permission to manage keys inside
# the vault under Azure RBAC mode so key creation does not 403.
resource "azurerm_role_assignment" "deployer_crypto_officer" {
  scope                = azurerm_key_vault.crypto_vault.id
  role_definition_name = "Key Vault Crypto Officer"
  principal_id         = data.azurerm_client_config.current.object_id
}

# The Contabo app: wrap/unwrap on this vault's keys, nothing more.
resource "azurerm_role_assignment" "app_crypto_user" {
  scope                = azurerm_key_vault.crypto_vault.id
  role_definition_name = "Key Vault Crypto User"
  principal_id         = var.app_sp_object_id
}

# The wrapping key. RSA, software-protected. key_opts are wrap/unwrap ONLY --
# the KEK never decrypts arbitrary data. The pasted config's "RSA-HSM 3072 for
# row-level AES" was a category error: RSA wraps a key, it does not do row
# cryptography.
resource "azurerm_key_vault_key" "kek" {
  name         = "phi-dek-wrapping-key"
  key_vault_id = azurerm_key_vault.crypto_vault.id
  key_type     = "RSA"
  key_size     = 3072
  key_opts     = ["wrapKey", "unwrapKey"]

  # Automated rotation policy to regularly refresh the KEK per HIPAA/NIST guidance.
  rotation_policy {
    automatic {
      time_before_expiry = "P30D"
    }
    expire_after         = "P180D"
    notify_before_expiry = "P29D"
  }

  # The key create must not race ahead of the roles that authorize key creation and usage.
  depends_on = [
    azurerm_role_assignment.deployer_crypto_officer,
    azurerm_role_assignment.app_crypto_user,
  ]
}

# Audit logging is OFF by default; HIPAA 164.312(b) requires it.
resource "azurerm_monitor_diagnostic_setting" "vault_audit" {
  name                       = "kv-audit"
  target_resource_id         = azurerm_key_vault.crypto_vault.id
  log_analytics_workspace_id = var.log_analytics_workspace_id

  enabled_log {
    category = "AuditEvent"
  }
}
