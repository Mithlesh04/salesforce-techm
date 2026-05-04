import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.3',
    info: {
      title: 'Telecom Cart Experience API',
      version: '1.0.0',
      description:
        'A thin Experience API that powers a telecom shopping cart on top of a ' +
        'non-persistent Salesforce cart context.\n\n' +
        '**Prices** are always expressed as **integers in cents** (e.g. $49.99 → `4999`).\n\n' +
        '**Cart TTL** — Salesforce contexts expire after 30 minutes. Any mutation ' +
        'on an expired cart returns `410 Gone`.',
      contact: {
        name: 'Telecom Cart API',
      },
    },
    servers: [
      { url: 'http://localhost:3000', description: 'Local development server' },
    ],
    tags: [
      { name: 'Health', description: 'Liveness probe' },
      { name: 'Carts', description: 'Cart lifecycle management' },
      { name: 'Items', description: 'Cart item operations' },
      { name: 'Checkout', description: 'Cart checkout and order creation' },
    ],
    components: {
      schemas: {
        // ── Enums ───────────────────────────────────────────────────────────
        ProductType: {
          type: 'string',
          enum: ['PLAN', 'ADDON', 'DEVICE', 'SIM'],
          example: 'PLAN',
        },
        CartStatus: {
          type: 'string',
          enum: ['OPEN', 'EXPIRED', 'CHECKED_OUT'],
          example: 'OPEN',
        },
        // ── Entities ─────────────────────────────────────────────────────────
        CartItem: {
          type: 'object',
          required: ['id', 'productId', 'productType', 'name', 'quantity', 'unitPrice', 'totalPrice'],
          properties: {
            id: {
              type: 'string',
              description: 'Salesforce-generated item ID (sf-item-*).',
              example: 'sf-item-abc123',
            },
            productId: { type: 'string', example: 'plan-unlimited-5g' },
            productType: { $ref: '#/components/schemas/ProductType' },
            name: { type: 'string', example: 'Unlimited 5G Plan' },
            quantity: { type: 'integer', minimum: 1, example: 1 },
            unitPrice: {
              type: 'integer',
              description: 'Unit price in cents.',
              minimum: 0,
              example: 4999,
            },
            totalPrice: {
              type: 'integer',
              description: 'unitPrice × quantity, in cents.',
              example: 4999,
            },
          },
        },
        Cart: {
          type: 'object',
          required: ['id', 'contextId', 'customerId', 'status', 'items', 'subtotal', 'createdAt', 'updatedAt', 'expiresAt'],
          properties: {
            id: { type: 'string', format: 'uuid', example: 'd290f1ee-6c54-4b01-90e6-d701748f0851' },
            contextId: {
              type: 'string',
              description: 'Salesforce context ID backing this cart.',
              example: 'sf-ctx-e4a7f831-...',
            },
            customerId: { type: 'string', example: 'cust-00190' },
            status: { $ref: '#/components/schemas/CartStatus' },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/CartItem' },
            },
            subtotal: {
              type: 'integer',
              description: 'Sum of all item totalPrices, in cents.',
              example: 9998,
            },
            createdAt: { type: 'string', format: 'date-time', example: '2026-05-04T08:00:00.000Z' },
            updatedAt: { type: 'string', format: 'date-time', example: '2026-05-04T08:05:00.000Z' },
            expiresAt: {
              type: 'string',
              format: 'date-time',
              description: 'Mirrors the Salesforce context expiry (30 min from creation).',
              example: '2026-05-04T08:30:00.000Z',
            },
          },
        },
        Order: {
          type: 'object',
          required: ['orderId', 'cartId', 'customerId', 'items', 'total', 'status', 'createdAt'],
          properties: {
            orderId: { type: 'string', example: 'sf-order-12345' },
            cartId: { type: 'string', format: 'uuid' },
            customerId: { type: 'string', example: 'cust-00190' },
            items: {
              type: 'array',
              items: { $ref: '#/components/schemas/CartItem' },
            },
            total: {
              type: 'integer',
              description: 'Order total in cents.',
              example: 9998,
            },
            status: { type: 'string', enum: ['CONFIRMED'], example: 'CONFIRMED' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        // ── Request bodies ────────────────────────────────────────────────────
        CreateCartRequest: {
          type: 'object',
          required: ['customerId'],
          properties: {
            customerId: { type: 'string', example: 'cust-00190' },
          },
        },
        AddItemRequest: {
          type: 'object',
          required: ['productId', 'productType', 'name', 'quantity', 'unitPrice'],
          properties: {
            productId: { type: 'string', example: 'plan-unlimited-5g' },
            productType: { $ref: '#/components/schemas/ProductType' },
            name: { type: 'string', example: 'Unlimited 5G Plan' },
            quantity: { type: 'integer', minimum: 1, example: 1 },
            unitPrice: {
              type: 'integer',
              minimum: 0,
              description: 'Price per unit in cents.',
              example: 4999,
            },
          },
        },
        UpdateItemRequest: {
          type: 'object',
          required: ['quantity'],
          properties: {
            quantity: { type: 'integer', minimum: 1, example: 3 },
          },
        },
        // ── Response wrappers ─────────────────────────────────────────────────
        CartResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { $ref: '#/components/schemas/Cart' },
          },
        },
        OrderResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: true },
            data: { $ref: '#/components/schemas/Order' },
          },
        },
        // ── Errors ────────────────────────────────────────────────────────────
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                code: { type: 'string', example: 'CART_NOT_FOUND' },
                message: { type: 'string', example: 'Cart cart-abc not found' },
              },
            },
          },
        },
      },
      // ── Reusable responses ────────────────────────────────────────────────────
      responses: {
        CartNotFound: {
          description: 'Cart not found.',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
          },
        },
        CartExpired: {
          description: 'Cart has expired (Salesforce context TTL elapsed).',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
          },
        },
        CartNotOpen: {
          description: 'Cart is not in OPEN status (already checked out).',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
          },
        },
        ValidationError: {
          description: 'Invalid request payload.',
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
          },
        },
      },
      // ── Path parameters ───────────────────────────────────────────────────────
      parameters: {
        cartId: {
          name: 'cartId',
          in: 'path',
          required: true,
          schema: { type: 'string', format: 'uuid' },
          description: 'The cart UUID.',
          example: 'd290f1ee-6c54-4b01-90e6-d701748f0851',
        },
        itemId: {
          name: 'itemId',
          in: 'path',
          required: true,
          schema: { type: 'string' },
          description: 'The Salesforce-generated cart item ID.',
          example: 'sf-item-abc123',
        },
      },
    },
    // ── Paths ─────────────────────────────────────────────────────────────────
    paths: {
      '/health': {
        get: {
          tags: ['Health'],
          summary: 'Liveness probe',
          description: 'Returns 200 when the server is running. Suitable for load-balancer health checks.',
          operationId: 'getHealth',
          responses: {
            '200': {
              description: 'Server is healthy.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      status: { type: 'string', example: 'ok' },
                      timestamp: { type: 'string', format: 'date-time' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/carts': {
        post: {
          tags: ['Carts'],
          summary: 'Create a new cart',
          description:
            'Creates a Salesforce cart context and returns an OPEN cart. ' +
            'The cart expires 30 minutes after creation.',
          operationId: 'createCart',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CreateCartRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Cart created.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/CartResponse' } },
              },
            },
            '400': { $ref: '#/components/responses/ValidationError' },
          },
        },
      },
      '/carts/{cartId}': {
        get: {
          tags: ['Carts'],
          summary: 'Get a cart by ID',
          operationId: 'getCart',
          parameters: [{ $ref: '#/components/parameters/cartId' }],
          responses: {
            '200': {
              description: 'Cart found.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/CartResponse' } },
              },
            },
            '404': { $ref: '#/components/responses/CartNotFound' },
            '410': { $ref: '#/components/responses/CartExpired' },
          },
        },
        delete: {
          tags: ['Carts'],
          summary: 'Delete a cart',
          description: 'Permanently removes the cart from the store.',
          operationId: 'deleteCart',
          parameters: [{ $ref: '#/components/parameters/cartId' }],
          responses: {
            '204': { description: 'Cart deleted. No body.' },
            '404': { $ref: '#/components/responses/CartNotFound' },
          },
        },
      },
      '/carts/{cartId}/items': {
        post: {
          tags: ['Items'],
          summary: 'Add an item to the cart',
          description:
            'Delegates the mutation to Salesforce; the Salesforce side generates ' +
            'the item ID. The cart must be OPEN.',
          operationId: 'addItem',
          parameters: [{ $ref: '#/components/parameters/cartId' }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/AddItemRequest' },
              },
            },
          },
          responses: {
            '201': {
              description: 'Item added. Returns the updated cart.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/CartResponse' } },
              },
            },
            '400': { $ref: '#/components/responses/ValidationError' },
            '404': { $ref: '#/components/responses/CartNotFound' },
            '409': { $ref: '#/components/responses/CartNotOpen' },
            '410': { $ref: '#/components/responses/CartExpired' },
          },
        },
      },
      '/carts/{cartId}/items/{itemId}': {
        put: {
          tags: ['Items'],
          summary: 'Update item quantity',
          description: 'Updates the quantity of an existing cart item. The cart must be OPEN.',
          operationId: 'updateItem',
          parameters: [
            { $ref: '#/components/parameters/cartId' },
            { $ref: '#/components/parameters/itemId' },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/UpdateItemRequest' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Item updated. Returns the updated cart.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/CartResponse' } },
              },
            },
            '400': { $ref: '#/components/responses/ValidationError' },
            '404': { $ref: '#/components/responses/CartNotFound' },
            '409': { $ref: '#/components/responses/CartNotOpen' },
            '410': { $ref: '#/components/responses/CartExpired' },
          },
        },
        delete: {
          tags: ['Items'],
          summary: 'Remove an item from the cart',
          description: 'Removes the specified item. The cart must be OPEN.',
          operationId: 'removeItem',
          parameters: [
            { $ref: '#/components/parameters/cartId' },
            { $ref: '#/components/parameters/itemId' },
          ],
          responses: {
            '200': {
              description: 'Item removed. Returns the updated cart.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/CartResponse' } },
              },
            },
            '404': { $ref: '#/components/responses/CartNotFound' },
            '409': { $ref: '#/components/responses/CartNotOpen' },
            '410': { $ref: '#/components/responses/CartExpired' },
          },
        },
      },
      '/carts/{cartId}/checkout': {
        post: {
          tags: ['Checkout'],
          summary: 'Checkout the cart',
          description:
            'Submits the cart to Salesforce and creates an order. ' +
            'The cart must be OPEN and non-empty. The Salesforce context is consumed on success.',
          operationId: 'checkout',
          parameters: [{ $ref: '#/components/parameters/cartId' }],
          responses: {
            '201': {
              description: 'Order created.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/OrderResponse' } },
              },
            },
            '400': {
              description: 'Cart is empty.',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } },
              },
            },
            '404': { $ref: '#/components/responses/CartNotFound' },
            '409': { $ref: '#/components/responses/CartNotOpen' },
            '410': { $ref: '#/components/responses/CartExpired' },
          },
        },
      },
    },
  },
  apis: [], // all definitions are inline above
};

export const swaggerSpec = swaggerJsdoc(options);
