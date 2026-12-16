import { env } from "cloudflare:workers";
import OAuthProvider, { type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { McpAgent } from "agents/mcp";
import { Hono } from "hono";
import { authorize, callback, confirmConsent, tokenExchangeCallback } from "./auth";
import type { UserProps } from "./types";

//handles the authorization layer using oauth0 for our todos-api

export class Auth0McpAgent extends McpAgent<Env, unknown, UserProps> {
	server = new McpServer({
		name: "Auth0 OIDC Proxy Demo",
		version: "1.0.0",
	});

	async init() {
		const getUserProps = () => {
			if (!this.props) {
				throw new Error("Missing authenticated user context");
			}
			return this.props;
		};

		// Useful for debugging. This will show the current user's claims and the Auth0 tokens.
		this.server.registerTool(
			"whoami",
			{ description: "Get the current user's details" },
			async () => ({
				content: [{ text: JSON.stringify(getUserProps().claims, null, 2), type: "text" }],
			}),
		);

		// Call the Todos API on behalf of the current user.
		this.server.registerTool(
			"list-todos",
			{ description: "List the current user's todos" },
			async () => {
				try {
					const response = await fetch(`${this.env.API_BASE_URL}/api/todos`, {
						headers: {
							Authorization: `Bearer ${getUserProps().tokenSet.accessToken}`,
						},
					});

					const data = await response.json();
					return {
						content: [{ text: JSON.stringify(data), type: "text" }],
					};
				} catch (e) {
					return {
						content: [{ text: `The call to the Todos API failed: ${e}`, type: "text" }],
					};
				}
			},
		);

		// Get the current user's billing settings.
		// Note that read:billing is not being requested by the MCP server, meaning that this request will fail.
		// This is to show it's possible to implement scenarios where the MCP server can only call the APIs which the user has consented to.
		this.server.registerTool(
			"list-billing",
			{ description: "List the current user's billing settings" },
			async () => {
				const response = await fetch(`${this.env.API_BASE_URL}/api/billing`, {
					headers: {
						Authorization: `Bearer ${getUserProps().tokenSet.accessToken}`,
					},
				});

				return {
					content: [{ text: await response.text(), type: "text" }],
				};
			},
		);
	}
}

// Initialize the Hono app with the routes for the OAuth Provider.
const app = new Hono<{ Bindings: Env & { OAUTH_PROVIDER: OAuthHelpers } }>();
app.get("/authorize", authorize);
app.post("/authorize", confirmConsent);
app.get("/callback", callback);

export default new OAuthProvider<Env>({
	apiHandlers: {
		"/sse": Auth0McpAgent.serveSSE("/sse"),
	},
	authorizeEndpoint: "/authorize",
	clientRegistrationEndpoint: "/register",
	defaultHandler: app,
	tokenEndpoint: "/token",
	tokenExchangeCallback,
	// The URL MCP clients connect to. Every token is bound to it.
	resourceMetadata: { resource: env.MCP_RESOURCE },
});
