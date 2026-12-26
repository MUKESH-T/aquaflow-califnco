<div align="center">

# 💧 AquaFlow

**Full-Stack E-Commerce Platform for Water Purifiers, Dispensers, Pumps, Filters & Spares**

*Califnco — Round 1 Technical Assignment (Software Developer Hiring)*

![Built by MUKESH-T](https://img.shields.io/badge/Built%20by-MUKESH--T-087FC3?style=flat-square)
![React Native](https://img.shields.io/badge/Mobile-Expo%20%2F%20React%20Native-12345A?style=flat-square)
![React](https://img.shields.io/badge/Admin-React%20%2B%20Vite-087FC3?style=flat-square)
![Node.js](https://img.shields.io/badge/Backend-Express%20%2B%20TypeScript-16834A?style=flat-square)
![Firebase](https://img.shields.io/badge/Database-Firebase%20Auth%20%2B%20Firestore-A66B00?style=flat-square)
![Razorpay](https://img.shields.io/badge/Payments-Razorpay%20Test%20Mode-06669E?style=flat-square)

</div>

---

## Overview

**AquaFlow** is a multi-role e-commerce system built with a **₹0-cost stack** covering three connected applications synced in real time through Firebase Firestore:

| Module | Folder | Stack | Purpose |
|---|---|---|---|
| **Mobile App (Android)** | `mobile/` | Expo, React Native, TypeScript, Firebase, Razorpay | Customer & Dealer shopping app with live catalog, cart, checkout, payments, and order tracking |
| **Backend API** | `backend/` | Node.js, Express 5, TypeScript, Firebase Admin SDK, Razorpay, Cloudinary | Trusted server for price validation, Razorpay order creation & signature verification, stock updates, and admin APIs |
| **Admin Dashboard** | `admin/` | React 19, Vite, TypeScript, Firebase | Live web console to manage products, categories, dealer approvals, orders, and users (deployable on Vercel) |

---

## Features

### Customer Role (`mobile/`)
- Email/password authentication (Firebase Auth) with persistent session (`AsyncStorage`)
- Live catalog of **50 products** across 5 categories (`purifiers`, `dispensers`, `pumps`, `filters`, `spares`)
- Search by name/SKU, category filter chips, product detail view with **image lightbox/zoom**
- Real-time shopping cart synced with Firestore and availability status (`In stock` / `Out of stock`)
- Delivery address checkout + **Razorpay Test Mode** payment flow
- Real-time order history, detailed order receipts, and profile management
- In-app dealer application submission from the Profile screen

### Dealer Role (`mobile/`)
- Dedicated dealer registration (`role: "dealer"`, `dealerStatus: "pending"`)
- Pending / rejected status gate until approved by an admin
- Unlocks **wholesale pricing** automatically once approved (`users.dealerStatus === "approved"`)
- Bulk cart ordering, server-validated wholesale Razorpay checkout, and live order history

### Admin Panel (`admin/`)
- Protected by Firebase Auth custom claim (`admin: true`)
- **Live real-time sync** across all 5 Firestore collections (`products`, `categories`, `users`, `dealerApplications`, `orders`) — works both with the backend API and directly via Firestore when deployed on Vercel
- Dashboard KPIs (products, orders, verified revenue, pending dealers, users) computed live
- Create/edit/enable/disable products, manage categories, upload images to **Cloudinary** (via backend API)
- Approve/reject dealer applications with optional review note (syncs immediately to the mobile app)
- Live orders table with automatic updates without page refresh, order detail modal, and status transitions

### Security Highlights
- **Zero client trust for payments/pricing:** Backend reads cart items directly from Firestore, calculates retail/wholesale price server-side from authoritative user role, and verifies Razorpay HMAC-SHA256 signatures with `crypto.timingSafeEqual`
- **Atomic & idempotent order confirmation:** Firestore transaction checks stock, decrements inventory, records payment, updates order status, clears cart, and creates a notification
- **Role-based Firestore rules:** Users cannot self-assign `admin` or `approved` dealer status (`backend/src/firestore.rules`)
- **Secrets protected:** All `.env` files and `firebase-service-account.json` are excluded via `.gitignore`

---

## Project Structure

```text
aquaflow-califnco/
├── admin/                  # React + Vite Admin Panel (Vercel-ready)
│   ├── src/config/         # Firebase web SDK setup
│   ├── src/services/       # Backend API client + live Firestore sync/fallback
│   ├── src/types/          # Shared TypeScript interfaces
│   └── src/App.tsx         # Dashboard, Products, Categories, Dealers, Orders, Users
├── backend/                # Express + TypeScript API Server
│   ├── assets/products/    # Source product images uploaded to Cloudinary
│   └── src/
│       ├── config/         # Firebase Admin, Razorpay, Cloudinary configs
│       ├── controllers/    # Catalog, User, Cart, Order, Admin handlers
│       ├── middleware/     # Firebase token auth & role guards
│       ├── routes/         # REST API route definitions
│       ├── scripts/        # Seeding, Cloudinary upload, Razorpay test, set admin claim
│       └── firestore.rules # Firestore security rules
├── mobile/                 # Expo React Native Android App
│   └── src/
│       ├── components/     # Optimized Cloudinary ProductImage component
│       ├── config/         # Firebase client config with RN persistence
│       ├── hooks/          # Live user profile & dealer status hook
│       ├── navigation/     # Auth-gated RootNavigator & bottom tabs
│       ├── screens/        # Auth, Home, Categories, Detail, Cart, Checkout, Payment, Orders, Profile
│       └── services/       # API client, Auth, Cart, Category, Order, Product, User services
├── .gitignore
└── README.md
```

---

## Setup & Local Development

### Prerequisites
- Node.js 18+
- Firebase project (Spark plan: Auth + Firestore)
- Razorpay Test Mode keys (`rzp_test_*`)
- Cloudinary free account
- Android Studio / emulator or physical Android device (Expo development build required for native `react-native-razorpay`)

### 1. Backend API (`backend/`)
```powershell
cd backend
npm install
Copy-Item .env.example .env
# Fill in FIREBASE_SERVICE_ACCOUNT_PATH, CLOUDINARY_*, and RAZORPAY_* in backend/.env
# Place your Firebase Admin key at backend/credentials/firebase-service-account.json
npm run dev
```
API runs at `http://0.0.0.0:5000` (health check: `GET /health`).

Useful helper scripts:
```powershell
npm run seed:products     # Seed 50 products & 5 categories to Firestore
npm run upload:images     # Upload product images to Cloudinary
npm run test:razorpay     # Verify Razorpay Test Mode connectivity
npm run set:admin -- <email>  # Grant admin: true custom claim to an existing user
npm run typecheck         # Run TypeScript checks
```

### 2. Admin Panel (`admin/`)
```powershell
cd admin
npm install
Copy-Item .env.example .env
# Fill in VITE_FIREBASE_* and optional VITE_API_URL in admin/.env
npm run dev
```
Build for production / Vercel:
- Root Directory: `admin`
- Build Command: `npm run build`
- Output Directory: `dist`
- Add `VITE_FIREBASE_*` (and optional `VITE_API_URL`) in Vercel Environment Variables

ADMIN CREDITIONALS
- mail: admin@gmail.com
- password: admin123

### 3. Mobile App (`mobile/`)
```powershell
cd mobile
npm install
Copy-Item .env.example .env
# Set EXPO_PUBLIC_FIREBASE_* and EXPO_PUBLIC_API_URL:
#   - Android Emulator: http://10.0.2.2:5000
#   - Physical Phone (same Wi-Fi): http://<your-pc-lan-ip>:5000
npx expo run:android      # Required once for native Razorpay SDK
npx expo start -c         # Start Metro bundler (clear cache after editing .env)
```

---

## Key API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/health` | Public | Server health check |
| `GET` | `/api/products` | Optional | Active catalog (includes wholesale prices for approved dealers) |
| `GET` | `/api/categories` | Public | Active categories with product counts |
| `GET/PUT` | `/api/users/me` | User | Fetch / update profile & saved address |
| `POST` | `/api/dealers/apply` | User | Submit dealer application |
| `GET/POST/PATCH/DELETE` | `/api/cart/*` | User | Server-side cart management |
| `POST` | `/api/orders/create-payment-order` | User / Approved Dealer | Creates Razorpay Test Mode order from Firestore cart |
| `POST` | `/api/orders/verify-payment` | User | Verifies Razorpay HMAC signature & confirms order atomically |
| `POST` | `/api/orders/payment-failed` | User | Marks cancelled/failed attempts safely |
| `GET` | `/api/orders` | User | List user's orders |
| `GET/POST/PATCH` | `/api/admin/*` | Admin (`admin: true`) | Stats, products, categories, dealers, users, orders |

---

## Assignment Scope Status

| Area | Status |
|---|---|
| Mobile App — Customer & Dealer flows | ✅ Implemented |
| Razorpay Test Mode checkout & backend verification | ✅ Implemented |
| Admin Panel with real-time Firestore sync | ✅ Implemented |
| Product images via Cloudinary (50 items) | ✅ Implemented |
| Product image lightbox/zoom | ✅ Implemented |
| AI Daily Instagram Automation (n8n + Gemini + HF + Meta Graph API) | ⏳ Planned (next phase) |
| Service Booking, Maps picker, FCM Push, EmailJS/SMS | ⏳ Planned |

---

<div align="center">

<sub>💧 **AquaFlow** · Designed & Developed by **MUKESH-T** ([GitHub](https://github.com/MUKESH-T/aquaflow-califnco)) · © 2026 MUKESH-T · All Rights Reserved</sub>

</div>
