export default `#graphql
  enum PaymentStatus { created succeeded review refunding refunded refund_failed }

  type Payment {
    _id: ID!
    order: ID!
    amount: Float!
    refundedAmount: Float!
    currency: String!
    status: PaymentStatus!
    createdAt: String!
    updatedAt: String!
  }
  type Checkout {
    paymentId: ID!
    provider: String!
    publicKey: String!
    providerOrderId: String!
    amountPaise: Int!
    amount: Float!
    currency: String!
  }
  type CheckoutResponse {
    success: Boolean!
    message: String!
    checkout: Checkout
    errors: [ValidationError!]
  }
  type PaymentResponse {
    success: Boolean!
    message: String!
    payment: Payment
    errors: [ValidationError!]
  }
  type PaymentListResponse {
    success: Boolean!
    message: String!
    payments: [Payment!]
    total: Int
    offset: Int
    limit: Int
    count: Int
    errors: [ValidationError!]
  }
  input PaymentListInput { offset: Int = 0, limit: Int = 10, status: PaymentStatus }

  extend type Query {
    paymentForOrder(input: OrderIdInput!): PaymentResponse!
    getAllPayments(input: PaymentListInput): PaymentListResponse!
  }
  extend type Mutation {
    startPayment(input: OrderIdInput!): CheckoutResponse!
    payInSandbox(input: OrderIdInput!): BasicResponse!
  }
`;
