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

  # Default-deny. Reachable only from the Contabo host's static IP -- achievable
  # precisely because the app left Vercel's rotating egress for a fixed address.
  public_network_access_enabled = true
  network_acls {
    bypass         = "AzureServices"
    default_action = "Deny"
    ip_rules       = [var.contabo_egress_cidr]
  }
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

  # The key create must not race ahead of the role that authorizes it.
  depends_on = [azurerm_role_assignment.app_crypto_user]
}

# The Contabo app: wrap/unwrap on this vault's keys, nothing more.
resource "azurerm_role_assignment" "app_crypto_user" {
  scope                = azurerm_key_vault.crypto_vault.id
  role_definition_name = "Key Vault Crypto User"
  principal_id         = var.app_sp_object_id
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
