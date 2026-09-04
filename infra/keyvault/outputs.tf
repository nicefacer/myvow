output "key_vault_uri" {
  value = azurerm_key_vault.crypto_vault.vault_uri
}

# Versionless id, so the app pins a key name and picks up rotations. The pasted
# config referenced azurerm_key_vault_key_db_master_key.id -- a syntax error
# (missing resource/name separation) and version-pinned besides.
output "kek_versionless_id" {
  value = azurerm_key_vault_key.kek.versionless_id
}
