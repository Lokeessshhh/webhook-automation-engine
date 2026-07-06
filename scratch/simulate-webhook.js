const crypto = require('crypto');
const http = require('http');

console.log('>>> [Simulation] Connecting to local Debales Engine...');

// Helper to make HTTP requests
function httpRequest(options, body = '') {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body: data ? JSON.parse(data) : null
        });
      });
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (body) {
      req.write(body);
    }
    req.end();
  });
}

async function run() {
  try {
    // 1. Fetch Tenants
    const tenantRes = await httpRequest({
      hostname: 'localhost',
      port: 3000,
      path: '/api/admin/tenants',
      method: 'GET'
    });

    const tenants = tenantRes.body;
    if (!tenants || tenants.length === 0) {
      console.error('No tenants found. Make sure the backend is running and database is populated.');
      process.exit(1);
    }

    const tenant = tenants[0];
    const tenantId = tenant._id;
    console.log(`>>> [Simulation] Acting as tenant: ${tenant.name} (${tenantId})`);

    // ==========================================
    // TEST 1: Shopify Webhook
    // ==========================================
    console.log('\n=== Test 1: Ingesting Shopify Webhook ===');
    const shopifyEventId = 'wh_shp_node_' + Math.random().toString(36).substring(2, 10);
    const shopifyPayload = JSON.stringify({
      id: 888777666,
      total_price: 650.00,
      currency: 'USD',
      customer: {
        email: 'node-buyer@acme.com',
        name: 'Node Buyer'
      }
    });

    // Sign Shopify HMAC (Base64)
    const shopifyHmac = crypto
      .createHmac('sha256', tenant.shopifySecret)
      .update(shopifyPayload)
      .digest('base64');

    console.log(`Sending first Shopify webhook (ID: ${shopifyEventId})...`);
    let shpRes1 = await httpRequest({
      hostname: 'localhost',
      port: 3000,
      path: `/api/webhooks/${tenantId}/shopify`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Webhook-Id': shopifyEventId,
        'X-Shopify-Topic': 'orders/create',
        'X-Shopify-Hmac-Sha256': shopifyHmac
      }
    }, shopifyPayload);
    console.log('Response:', shpRes1.body);

    console.log('Sending duplicate Shopify webhook...');
    let shpRes2 = await httpRequest({
      hostname: 'localhost',
      port: 3000,
      path: `/api/webhooks/${tenantId}/shopify`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Webhook-Id': shopifyEventId,
        'X-Shopify-Topic': 'orders/create',
        'X-Shopify-Hmac-Sha256': shopifyHmac
      }
    }, shopifyPayload);
    console.log('Response (Should be deduplicated):', shpRes2.body);

    // ==========================================
    // TEST 2: Custom Webhook
    // ==========================================
    console.log('\n=== Test 2: Ingesting Custom Webhook ===');
    const customEventId = 'wh_cst_node_' + Math.random().toString(36).substring(2, 10);
    const customPayload = JSON.stringify({
      amount: 450.00,
      gateway: 'stripe',
      reason: 'expired_card',
      customer: {
        name: 'Alex Smith',
        email: 'alex@example.com'
      }
    });

    // Sign Custom HMAC (Hex)
    const customHmac = crypto
      .createHmac('sha256', tenant.customSecret)
      .update(customPayload)
      .digest('hex');

    console.log(`Sending first Custom webhook (ID: ${customEventId})...`);
    let cstRes1 = await httpRequest({
      hostname: 'localhost',
      port: 3000,
      path: `/api/webhooks/${tenantId}/custom`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': customEventId,
        'X-Event-Type': 'payment.failed',
        'X-Debales-Signature': customHmac
      }
    }, customPayload);
    console.log('Response:', cstRes1.body);

    console.log('Sending duplicate Custom webhook...');
    let cstRes2 = await httpRequest({
      hostname: 'localhost',
      port: 3000,
      path: `/api/webhooks/${tenantId}/custom`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Idempotency-Key': customEventId,
        'X-Event-Type': 'payment.failed',
        'X-Debales-Signature': customHmac
      }
    }, customPayload);
    console.log('Response (Should be deduplicated):', cstRes2.body);

    console.log('\n>>> [Simulation] Webhook testing complete. Open http://localhost:3000/dashboard to see logs.');

  } catch (err) {
    console.error('Error running simulation:', err.message);
    if (err.code === 'ECONNREFUSED') {
      console.error('Please make sure your NestJS server is running on port 3000.');
    }
  }
}

run();
