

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

`npm test` runs the regression tests (no database needed). Deploys to Render's free plan from `render.yaml`,
with a free MongoDB Atlas database; settings are listed in `.env.example`. The 2023 product data could not be
recovered, so the catalogue is rebuilt from the original product photos (`scripts/seed.js`).

### Photo credits

Twenty product photos are free photos from [Unsplash](https://unsplash.com) under the
[Unsplash License](https://unsplash.com/license) (free to use; credit not required, given with thanks):
[Cosmin Ursea](https://unsplash.com/@cosminursea), [Lee Campbell](https://unsplash.com/@leecampbell),
[Kiran CK](https://unsplash.com/@kiranck123), [C D-X](https://unsplash.com/@cdx2),
[Yarenci Hdz](https://unsplash.com/@pekeshorked), [Roger Cai](https://unsplash.com/@hi_roger),
[TheRegisti](https://unsplash.com/@theregisti), [Lynda Sanchez](https://unsplash.com/@naive_eye),
[Jonas Jacobsson](https://unsplash.com/@jonasjacobsson) [Nicolas J Leclercq](https://unsplash.com/@nicolasjleclercq), [Arturo Añez](https://unsplash.com/@americanaez225),
[Behnam Norouzi](https://unsplash.com/@behy_studio), [Zakir Hussain](https://unsplash.com/@zakir_hussain),
[Fausto Sandoval](https://unsplash.com/@uusaez), [Ales Nesetril](https://unsplash.com/@alesnesetril),
[N1CE](https://unsplash.com/@n1ce), [Jason Leung](https://unsplash.com/@ninjason),
[Faizur Rehman](https://unsplash.com/@fazurrehman), [Workperch](https://unsplash.com/@workperch)
and [Charles Patterson](https://unsplash.com/@charlespatterson).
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
