# Awinteck ExpressJS - Mongodb

### Author: [Samjay Awinteck](https://github.com/Samjay1)
### Date: 2025-02-21 08:00 PM
### Description: This is a simple ExpressJS application with TypeORM and MongoDB.


## Instructions to setup
1. Clone the repository
2. Run `npm install` to install all dependencies
3. Copy `.env.example` to `.env` (or extend your existing `.env`) and set `GOOGLE_CLIENT_ID` to the same Web Client ID as the frontend `VITE_GOOGLE_CLIENT_ID`
4. Run `npm run dev` to start the development server
5. Open your browser and navigate to http://localhost:{PORT}
6. You can now start coding

### Google sign-in (`POST /auth/google`)
- Verifies a Google ID token with `google-auth-library` (`audience` = `GOOGLE_CLIENT_ID`)
- Creates or links a member by email / `googleId`, then returns the same JWT session shape as password login
- In Google Cloud Console → OAuth client (Web): add **Authorized JavaScript origins** for `http://localhost:5173` and production; redirect URIs are not required for this GIS ID-token flow
- Admin panel login remains email/password only



### OPTIONAL - SWAGGER
5. To use swagger, Run `npm run generate-swagger`
6. Open your browser and navigate to http://localhost:{PORT}/swagger


## Instructions to deploy
1. `npm run build`
2. copy the build folder to server 
3. app.js is located at src/app.js
4. ensure that synchronize:true in data-source.js // to generate the db tables
5. `npm start`

Steps to run this project:

1. Run `npm i` command
2. Setup database settings inside `data-source.ts` file
3. Run `npm start` command



## Generate new Modules

Run `node generate -n <moduleName>`

eg. `node generate -n auth`