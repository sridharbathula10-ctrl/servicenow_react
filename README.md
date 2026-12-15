# ServiceNow Incident Manager — React JS

## Features
- OAuth token request to `https://dev514444.service-now.com/oauth_token.do`
- Incident list (`GET`)
- Create incident (`POST`)
- Update incident (`PATCH` through the Express `PUT` route)
- Delete incident (`DELETE`)
- Bearer access token attached to every ServiceNow Table API call
- Refresh-token support if the OAuth response provides a refresh token

## Setup
1. Install Node.js 18+ (Node 20 recommended).
2. Extract the ZIP and open the project folder.
3. Run `npm install`.
4. Copy `.env.example` to `.env`.
5. Add your ServiceNow OAuth Client ID and Client Secret in `.env`.
6. Run `npm run dev`.
7. Open `http://localhost:5173` and click **Get access token**.

## .env
```env
SERVICENOW_INSTANCE=https://dev514444.service-now.com
SERVICENOW_CLIENT_ID=your_client_id
SERVICENOW_CLIENT_SECRET=your_client_secret
SERVICENOW_USERNAME=your_username
SERVICENOW_PASSWORD=your_password
OAUTH_GRANT_TYPE=password
PORT=4000
```
Keep `.env` private. Never put client secrets or access tokens in React/Vite client code.

## OAuth refresh-token behavior
The Password grant sends the ServiceNow username and password from the backend environment to `oauth_token.do`. If the response includes a `refresh_token`, the backend uses it to renew access; otherwise it requests a new token with the configured grant when needed. Keep all credentials private in `.env`.

## ServiceNow endpoints
- Token: `POST /oauth_token.do` (form-urlencoded)
- List: `GET /api/now/table/incident`
- Create: `POST /api/now/table/incident`
- Update: `PATCH /api/now/table/incident/{sys_id}`
- Delete: `DELETE /api/now/table/incident/{sys_id}`

All Incident Table API requests include `Authorization: Bearer <access_token>` on the server.

## Deploy to Vercel
The repository includes a Vercel function at `api/index.js` that serves the Express API. In Vercel Project Settings → Environment Variables, add `SERVICENOW_INSTANCE`, `SERVICENOW_CLIENT_ID`, `SERVICENOW_CLIENT_SECRET`, `SERVICENOW_USERNAME`, `SERVICENOW_PASSWORD`, and `OAUTH_GRANT_TYPE=password`, then redeploy. Do not add these as `VITE_` variables. A missing variable causes the API to return HTTP 500; an OAuth 401 means ServiceNow rejected the credentials or OAuth client/grant configuration. Check the function logs to distinguish the two.

## Permissions
The OAuth integration user must have appropriate Incident table ACL permissions for read, create, update and delete. A 403 usually indicates a role, ACL, or REST access policy issue. Delete is destructive; test with a non-production record first.
