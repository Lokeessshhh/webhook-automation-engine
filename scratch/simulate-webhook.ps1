# PowerShell Webhook Simulation Script for Debales Engine
# This script sends sample webhooks with valid HMAC signatures, including duplicates.

$ErrorActionPreference = "Stop"

Write-Host ">>> [Simulation] Connecting to local Debales Engine..." -ForegroundColor Cyan

# 1. Check if server is running
try {
    $tenants = Invoke-RestMethod -Uri "http://localhost:3000/api/admin/tenants" -Method Get
} catch {
    Write-Error "Could not connect to Debales server at http://localhost:3000. Please start the server using 'npm run start:dev' first."
}

if ($tenants.Count -eq 0) {
    Write-Error "No tenants found on the server. Please verify database initialization."
}

# Use the first pre-populated tenant
$tenant = $tenants[0]
$tenantId = $tenant._id
$shopifySecret = $tenant.shopifySecret
$customSecret = $tenant.customSecret

Write-Host ">>> [Simulation] Acting on behalf of tenant: $($tenant.name)" -ForegroundColor Yellow
Write-Host ">>> [Simulation] Tenant ID: $tenantId" -ForegroundColor Yellow

# Helper Functions for HMAC signing
function Get-HmacSha256Base64($secret, $message) {
    $hmacsha = New-Object System.Security.Cryptography.HMACSHA256
    $hmacsha.Key = [System.Text.Encoding]::UTF8.GetBytes($secret)
    $signature = $hmacsha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($message))
    return [Convert]::ToBase64String($signature)
}

function Get-HmacSha256Hex($secret, $message) {
    $hmacsha = New-Object System.Security.Cryptography.HMACSHA256
    $hmacsha.Key = [System.Text.Encoding]::UTF8.GetBytes($secret)
    $signature = $hmacsha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($message))
    return [System.BitConverter]::ToString($signature).Replace("-", "").ToLower()
}

# ==========================================
# TEST 1: Shopify Webhook Ingestion & Duplication
# ==========================================
Write-Host "`n=== Test 1: Ingesting Shopify Webhook ===" -ForegroundColor Green

$shopifyEventId = "wh_shp_test_" + (Get-Random)
$shopifyPayload = @{
    id = 987654321
    total_price = 720.50
    currency = "USD"
    customer = @{
        email = "enterprise-buyer@acme.com"
        name = "Enterprise Buyer"
    }
} | ConvertTo-Json -Compress

$shopifyHmac = Get-HmacSha256Base64 -secret $shopifySecret -message $shopifyPayload

$headers = @{
    "Content-Type" = "application/json"
    "X-Shopify-Webhook-Id" = $shopifyEventId
    "X-Shopify-Topic" = "orders/create"
    "X-Shopify-Hmac-Sha256" = $shopifyHmac
}

Write-Host "Sending first Shopify webhook (ID: $shopifyEventId)..."
$response1 = Invoke-RestMethod -Uri "http://localhost:3000/api/webhooks/$tenantId/shopify" -Method Post -Headers $headers -Body $shopifyPayload
Write-Host "Response: $(ConvertTo-Json $response1)" -ForegroundColor DarkGreen

# Send Duplicate Webhook immediately
Write-Host "Sending duplicate Shopify webhook (Same ID)..."
$response2 = Invoke-RestMethod -Uri "http://localhost:3000/api/webhooks/$tenantId/shopify" -Method Post -Headers $headers -Body $shopifyPayload
Write-Host "Response (Should show deduplicated): $(ConvertTo-Json $response2)" -ForegroundColor DarkYellow


# ==========================================
# TEST 2: Custom Webhook Ingestion & Duplication
# ==========================================
Write-Host "`n=== Test 2: Ingesting Custom Webhook ===" -ForegroundColor Green

$customEventId = "wh_cst_test_" + (Get-Random)
$customPayload = @{
    amount = 350.00
    gateway = "stripe"
    reason = "insufficient_funds"
    customer = @{
        name = "John Doe"
        email = "john@example.com"
    }
} | ConvertTo-Json -Compress

$customHmac = Get-HmacSha256Hex -secret $customSecret -message $customPayload

$headers = @{
    "Content-Type" = "application/json"
    "X-Idempotency-Key" = $customEventId
    "X-Event-Type" = "payment.failed"
    "X-Debales-Signature" = $customHmac
}

Write-Host "Sending first Custom webhook (ID: $customEventId)..."
$response3 = Invoke-RestMethod -Uri "http://localhost:3000/api/webhooks/$tenantId/custom" -Method Post -Headers $headers -Body $customPayload
Write-Host "Response: $(ConvertTo-Json $response3)" -ForegroundColor DarkGreen

# Send Duplicate Webhook immediately
Write-Host "Sending duplicate Custom webhook (Same ID)..."
$response4 = Invoke-RestMethod -Uri "http://localhost:3000/api/webhooks/$tenantId/custom" -Method Post -Headers $headers -Body $customPayload
Write-Host "Response (Should show deduplicated): $(ConvertTo-Json $response4)" -ForegroundColor DarkYellow

Write-Host "`n>>> [Simulation] Webhook testing complete. Open the dashboard at http://localhost:3000/dashboard to inspect execution logs." -ForegroundColor Cyan
