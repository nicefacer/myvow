variable "resource_group_name" {
  type        = string
  description = "Existing resource group to hold the vault."
}

variable "location" {
  type    = string
  default = "eastus2"
}

variable "vault_name" {
  type    = string
  default = "kv-myvow-prod-01"
}

variable "contabo_egress_cidr" {
  type        = string
  description = "The Contabo host's static egress IP as a /32. The only network allowed past default-deny."
}

variable "app_sp_object_id" {
  type        = string
  description = "Object id of the service principal the Contabo app authenticates as (certificate credential)."
}

variable "log_analytics_workspace_id" {
  type        = string
  description = "Workspace that receives Key Vault AuditEvent logs (HIPAA 164.312(b))."
}

variable "deployment_ip_rules" {
  type        = list(string)
  default     = []
  description = "Optional list of deployment runner or administrator IPs/CIDRs to allow access during provisioning."
}
