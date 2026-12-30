# MunchMap

MunchMap is a food-ordering backend that connects students with food vendors. It supports account management, outlet information, menu availability, and an order workflow from placement through confirmation and fulfillment.

The project brings the main activities involved in ordering food into one platform: students can explore outlets and menus and place orders, vendors can maintain their food offerings and process orders, and administrators can manage user accounts and decide which outlets go live.

## Who it is for

- **Students:** View food outlets and menus, place orders, retrieve their order history, and manage their accounts.
- **Vendors:** Maintain outlet details, opening hours, open/closed status, menu items, and item availability, and process incoming orders.
- **Administrators:** View and manage platform user accounts, and approve outlets.

## Features

- Account registration, login, logout, profile updates, password changes, and account deletion.
- Outlet listings with names, locations, opening hours, and open/closed status.
- Menu items with descriptions, prices, categories, image URLs, and availability.
- Order creation with item quantities, totals calculated from the menu, a unique order number, and a daily number for each outlet.
- Online payment before an order reaches the outlet, with automatic full refunds for cancelled orders. A sandbox allows trying this without real money.
- Order retrieval and status updates for acceptance, completion, and cancellation.
- Live updates for orders, outlets, and menus.
- In-app and email notifications for orders and account security.
- Administrative user management and outlet approval.

## Current status

MunchMap is under development. The repository currently contains the backend implementation; a web or mobile interface is not included.

Payments support Razorpay and a sandbox; the Razorpay connection has not been tried with a real account yet. Locations are currently stored as text, and an interactive map is not included. The backend has health checks, monitoring, backups, and a production configuration, but it has not been deployed or load-tested yet.
