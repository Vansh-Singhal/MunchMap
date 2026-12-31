export default `#graphql
  type Notification {
    _id: ID!
    type: String!
    title: String!
    body: String!
    orderId: ID
    readAt: String
    createdAt: String!
  }
  type NotificationResponse {
    success: Boolean!
    message: String!
    notification: Notification
    errors: [ValidationError!]
  }
  type NotificationListResponse {
    success: Boolean!
    message: String!
    notifications: [Notification!]
    total: Int
    unreadCount: Int
    offset: Int
    limit: Int
    count: Int
    errors: [ValidationError!]
  }
  input NotificationIdInput { notificationId: ID! }
  input NotificationListInput { offset: Int = 0, limit: Int = 10, unreadOnly: Boolean = false }

  extend type Query {
    myNotifications(input: NotificationListInput): NotificationListResponse!
  }
  extend type Mutation {
    markNotificationRead(input: NotificationIdInput!): NotificationResponse!
    markAllNotificationsRead: BasicResponse!
  }
  extend type Subscription {
    notificationReceived: NotificationResponse!
  }
`;
