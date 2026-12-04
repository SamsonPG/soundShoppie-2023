

![sound shoppie on web](https://github.com/SamsonPG/soundShoppie-2023/assets/121846435/7f0e808a-a57a-4c60-92c0-1ee986785e74)

# soundShoppie

## 2026 revival (live demo)

A demo shop again: no real orders, no real money, Razorpay **test mode** only. Brought back in
2026 with Claude Code, which also made these fixes to the 2023 code before it went public again:

- the whole project folder (source and the `.env` secrets file) was downloadable: now only `sw.js` and `manifest.json` are served from the root;
- `/userimage/..%2F..%2F.env` read files outside the uploads folder: fixed;
- three admin actions had no login check, and admin passwords were stored as plain text: guarded, and bcrypt-hashed;
- profile, address, password and order pages trusted the user id in the URL or form, so one shopper could change another's account: every such route now checks ownership;
- checkout saved totals and the new wallet balance sent by the browser: amounts are worked out on the server;
- a visit to `/success?paymentStatus=success` marked an order paid: Razorpay payments are now verified by signature;
- PayPal used a retired SDK, never executed the payment and charged rupee totals as dollars: rebuilt on PayPal's Orders v2 API (sandbox), captured and amount-checked on the server;
- logins were kept in server memory (lost on every restart, and a leak in production): sessions are now stored in MongoDB;
- uploads had no type or size limit; outdated libraries had known vulnerabilities (`npm audit --omit=dev`: 0).

A second review in December 2026 tried each flow as an attacker, against a real database, and fixed:

- the cart page, coupons, search, the price-range filter and the admin sales report were broken: the
  NoSQL-injection guard (`sanitizeFilter`) also disabled the `$lte`/`$in`/`$regex` filters the code itself writes;
  those are now marked trusted, with user values forced to numbers or matched literally;
- the cash-on-delivery form saved any payment method as already paid (post "Razorpay", then cancel for a wallet refund);
- a delivered order could be cancelled for a refund, refunds paid back the list price (a coupon came back as wallet
  money), and two page loads at once could refund twice: one shared, atomic settlement now refunds exactly what was paid;
- applying a big coupon and then shrinking the cart made orders nearly free: a coupon covers at most half the order;
- a password reset step accepted any phone number with no code (dormant: text-message login is off here);
- stock: one shopper could reserve all of it, abandoned online payments added it back while still in a cart, and carts
  never released it unless the shopper pressed Log out: max 5 per item, atomic stock updates, idle carts released;
- sessions held the password hash and kept the pre-login session id; unlimited password guesses; no clickjacking or
  MIME-sniffing headers; a wallet vanished after renaming the account; a regex search crashed on `(`.

`npm test` runs the regression tests (no database needed); `npm run test:e2e` runs the shop end to end on a
throwaway in-memory MongoDB (sign-up, cart, wishlist, checkout, and every attack above). `npm run test:browser` drives the
shopper and admin pages in a real browser (the installed Edge; `PW_CHANNEL=chrome` for Chrome) on the same kind of local copy,
and `npm run check:live` checks the live site's public pages. Deploys to Render's free plan from `render.yaml`,
with a free MongoDB Atlas database; settings are listed in `.env.example`. The 2023 product data could not be
recovered, so the catalogue is rebuilt (`scripts/seed.js`, which upgrades a live catalogue in place).

### Photo credits

All 35 product photos (and the three hero banners, made from them) are free photos from
[Unsplash](https://unsplash.com) under the [Unsplash License](https://unsplash.com/license)
(free to use; credit not required, given with thanks). Each is cut out onto white and squared
(close-ups are cropped square); where a product has several photos they come from one
photographer's shoot. The product page shows the photographer too.

- Stefan Riedl: [photo](https://unsplash.com/photos/r2uugFQvAZ0)
- gomi: [photo 1](https://unsplash.com/photos/QV41ArqYbIE), [photo 2](https://unsplash.com/photos/dWzHgzm6TJ0), [photo 3](https://unsplash.com/photos/v-i5lzRiSPc), [photo 4](https://unsplash.com/photos/OgF4W7opw_U), [photo 5](https://unsplash.com/photos/xrXQ9dizarg), [photo 6](https://unsplash.com/photos/b9-r9L52UVI), [photo 7](https://unsplash.com/photos/54IdCUzNWFA)
- Kuiye Chen: [photo](https://unsplash.com/photos/NuOGFo4PudE)
- Nidheesh Kavalan: [photo](https://unsplash.com/photos/wscuT4NtHXE)
- Blaz Erzetic: [photo 1](https://unsplash.com/photos/wkJKmEvOps8), [photo 2](https://unsplash.com/photos/tqAmHGbIPdM), [photo 3](https://unsplash.com/photos/z1Y7CykA5Z8), [photo 4](https://unsplash.com/photos/80VLgM7z6yw), [photo 5](https://unsplash.com/photos/POSEpGFATJ0), [photo 6](https://unsplash.com/photos/FVO8Brah-yM), [photo 7](https://unsplash.com/photos/_KwrqAbjrbE), [photo 8](https://unsplash.com/photos/gmD-3m5caxM)
- Cosmin Ursea: [photo](https://unsplash.com/photos/0QAe85hi_Mw)
- Kiran CK: [photo](https://unsplash.com/photos/LSNJ-pltdu8)
- Andrey Matveev: [photo](https://unsplash.com/photos/OnUG2D_cWpg)
- Yarenci Hdz: [photo](https://unsplash.com/photos/Tt_TIhVpYoM)
- insung yoon: [photo 1](https://unsplash.com/photos/mru38VH7tII), [photo 2](https://unsplash.com/photos/r8rYXthJOZw), [photo 3](https://unsplash.com/photos/pCLu1XhmGiU)
- Lynda Sanchez: [photo](https://unsplash.com/photos/-WB52caEpmI)
- Nicolas Lafargue: [photo](https://unsplash.com/photos/Fj7l30GcAEQ)
- Moritz Kindler: [photo](https://unsplash.com/photos/en-9cltURag)
- Behnam Norouzi: [photo](https://unsplash.com/photos/qhqFVkrArIA)
- Suleman Serwar: [photo](https://unsplash.com/photos/L0NApha-j0w)
- Sam Grozyan: [photo 1](https://unsplash.com/photos/uNC9-RgzjTA), [photo 2](https://unsplash.com/photos/P7KF3cTRKcE), [photo 3](https://unsplash.com/photos/yDC3NXxrtyc)
- Robert Stump: [photo](https://unsplash.com/photos/EZL-sB9tFfI)
- Mathew Schwartz: [photo](https://unsplash.com/photos/E1n-5Emx38M)

Product names are generic and the descriptions are original; the shop is a demo.

## The 2023 project
An Ecommerce website using MongoDB, Express, Nodejs

> **How this was built:** my first project, made during Brototype's MERN training in 2023. Most of the code was generated from my prompts to ChatGPT and assembled by me; I'm now learning to write code by hand. Where this README says "I implemented", read "I built it with ChatGPT".
Headphones Shop Website
Welcome to my Headphones Shop Website! This project is my first and independent endeavor to create a user-friendly platform for all your headphone needs. I have incorporated various features and technologies to ensure a seamless shopping experience and prioritize the security of your transactions. Let's explore the key aspects of my website:

Features
OTP Login: To enhance security, I have implemented a one-time password (OTP) login system. This ensures that your authentication process is secure and reliable.

Extensive Product Listings: My website showcases a wide range of headphones available for purchase. Each product listing provides detailed information such as brand, price, specifications, and customer reviews. It allows you to make informed decisions and find the perfect pair of headphones.

Exciting Category-Based Offers: I understand the excitement of a great deal! To enhance your shopping experience, I offer special discounts and attractive deals on specific headphone categories. This way, you can explore different categories while enjoying significant savings.

Irresistible Offer Prices: I present prominently discounted prices for products that are currently on sale or part of a promotional campaign. Take advantage of these offers to get your favorite headphones at an excellent price.

Seamless Cart Management: Managing your shopping cart is effortless on my website. You can easily add headphones, review the items in your cart, and proceed to checkout without any hassle.

Secure Payment Options: Your security is my utmost priority. I support multiple payment gateways, including PayPal and Razorpay, to provide you with secure and convenient payment options. Choose the method that suits you best and complete your transactions with confidence.

Cash on Delivery (COD) Option: I understand that some customers prefer the flexibility of cash on delivery. To accommodate this preference, I offer a cash on delivery (COD) option. Simply select this method during checkout if it suits your needs.

Order Tracking: Once you've placed an order, I want to keep you informed every step of the way. You can easily track the status of your shipment and receive updates on the expected delivery dates.

Tech Stack
To bring you the best experience possible, I have utilized the following technologies:

MongoDB: I use this powerful NoSQL database to securely store and manage product details, user information, and order data.

Express.js: As a web application framework for Node.js, Express.js forms the backbone of my server-side logic and API endpoints.

Node.js: This JavaScript runtime environment enables me to run server-side code and handle client requests efficiently.

EJS (Embedded JavaScript): I have leveraged EJS as an embedded templating language. It seamlessly integrates JavaScript code within HTML, allowing me to create dynamic views and render data on the client-side.

Mongoose: Mongoose, an Object Data Modeling (ODM) library for MongoDB and Node.js, assists in data modeling and facilitates interactions with the MongoDB database.

HTML/CSS: I have utilized HTML and CSS to craft a visually appealing and responsive user interface.

JavaScript: JavaScript plays a vital role in my project, enabling client-side interactions and dynamic functionality.

Getting Started
Here's how you can get started and explore my Headphones Shop Website:

Clone the repository to your local machine.

Ensure that you have Node.js and MongoDB installed on your system.

In the project directory, install the necessary dependencies by running npm install.

Configure the MongoDB connection by updating the MongoDB URI in the configuration file.

Start the server by running node server.js or npm start.

Open your web browser and navigate to http://localhost:3000 to access the website.

Conclusion
As my first independent project, the Headphones Shop Website aims to provide you with an enjoyable and seamless shopping experience. I offer an extensive range of headphones coupled with features such as OTP login, multiple payment options, category-based offers, and more. By utilizing technologies such as MongoDB, Express, Node.js, EJS, and Mongoose, I ensure a secure and efficient platform. Explore the website and discover the perfect pair of headphones that match your style and preferences!
