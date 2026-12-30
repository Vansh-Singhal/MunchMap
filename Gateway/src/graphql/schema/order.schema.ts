export default `#graphql
  enum OrderStatus { pending confirmed accepted completed cancelled }
  enum OrderStatusUpdate { accepted completed cancelled }

  type OrderItem {
    menuItemId: ID!
    name: String!
    price: Float!
    quantity: Int!
  }
  type Order {
    _id: ID!
    orderNumber: Int!
    dailyNumber: Int!
    orderDate: String!
    user: ID!
    vendor: ID!
    outletName: String
    outlet: Vendor
    items: [OrderItem!]!
    totalPrice: Float!
    currency: String!
    status: OrderStatus!
    confirmedAt: String
    paymentDueAt: String
    createdAt: String!
    updatedAt: String!
  }
  type OrderResponse {
    success: Boolean!
    message: String!
    order: Order
    errors: [ValidationError!]
  }
  type OrderListResponse {
    success: Boolean!
    message: String!
    orders: [Order!]
    total: Int
    offset: Int
    limit: Int
    count: Int
    errors: [ValidationError!]
  }
  input OrderItemInput { menuItemId: ID!, quantity: Int! }
  input CreateOrderInput { idempotencyKey: ID!, vendorId: ID!, items: [OrderItemInput!]! }
  input OrderIdInput { orderId: ID! }
  input OrderPaginationInput { offset: Int = 0, limit: Int = 10 }
  input UpdateOrderStatusInput { orderId: ID!, status: OrderStatusUpdate! }

  extend type Query {
    getOrderById(input: OrderIdInput!): OrderResponse!
    myOrders(input: OrderPaginationInput): OrderListResponse!
    outletOrders(input: OrderPaginationInput): OrderListResponse!
    getAllOrders(input: OrderPaginationInput): OrderListResponse!
  }
  extend type Mutation {
    createOrder(input: CreateOrderInput!): OrderResponse!
    updateOrderStatus(input: UpdateOrderStatusInput!): OrderResponse!
    cancelMyOrder(input: OrderIdInput!): OrderResponse!
  }
  extend type Subscription {
    orderUpdated(input: OrderIdInput!): OrderResponse!
    outletOrderUpdated: OrderResponse!
  }
`;
