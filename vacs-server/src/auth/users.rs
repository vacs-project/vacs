use crate::APP_USER_AGENT;
use crate::http::error::AppError;
use anyhow::Context;
use axum_login::{AuthUser, AuthnBackend, UserId};
use oauth2::basic::BasicClient;
use oauth2::{
    AuthorizationCode, CsrfToken, EndpointNotSet, EndpointSet, PkceCodeChallenge, PkceCodeVerifier,
    TokenResponse,
};
use oauth2_reqwest::ReqwestClient;
use reqwest::Url;
use serde::{Deserialize, Serialize};
use vacs_protocol::vatsim::ClientId;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct User {
    pub cid: ClientId,
}

impl AuthUser for User {
    type Id = ClientId;

    fn id(&self) -> Self::Id {
        self.cid.clone()
    }

    fn session_auth_hash(&self) -> &[u8] {
        self.cid.as_bytes()
    }
}

#[derive(Clone, Deserialize)]
pub enum Credentials {
    OAuthCode {
        code: String,
        stored_state: String,
        received_state: String,
        pkce_verifier: String,
    },
    AccessToken {
        access_token: String,
    },
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::OAuthCode { .. } => f.debug_struct("OAuthCode").finish_non_exhaustive(),
            Self::AccessToken { .. } => f.debug_struct("AccessToken").finish_non_exhaustive(),
        }
    }
}

pub type VatsimOAuthClient =
    BasicClient<EndpointSet, EndpointNotSet, EndpointNotSet, EndpointNotSet, EndpointSet>;

#[derive(Debug, Clone)]
pub struct Backend {
    client: VatsimOAuthClient,
    http_client: reqwest::Client,
    vatsim_user_details_endpoint_url: String,
}

impl Backend {
    pub fn new(
        client: VatsimOAuthClient,
        vatsim_user_details_endpoint_url: String,
    ) -> anyhow::Result<Self> {
        Ok(Self {
            client,
            http_client: reqwest::ClientBuilder::new()
                .user_agent(APP_USER_AGENT)
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .context("Failed to build HTTP client")?,
            vatsim_user_details_endpoint_url,
        })
    }

    pub fn authorize_url(&self) -> (Url, CsrfToken, PkceCodeVerifier) {
        let (pkce_challenge, pkce_verifier) = PkceCodeChallenge::new_random_sha256();
        let (url, csrf_token) = self
            .client
            .authorize_url(CsrfToken::new_random)
            .set_pkce_challenge(pkce_challenge)
            .url();
        (url, csrf_token, pkce_verifier)
    }

    async fn fetch_user_details(&self, access_token: &str) -> Result<User, AppError> {
        let response = self
            .http_client
            .get(self.vatsim_user_details_endpoint_url.clone())
            .bearer_auth(access_token)
            .send()
            .await
            .context("Failed to get user details")?
            .error_for_status()
            .context("Received non-200 HTTP status code")?;

        let user_details = response
            .json::<ConnectUserDetails>()
            .await
            .context("Failed to parse response body")?;

        Ok(User {
            cid: user_details.data.cid,
        })
    }
}

impl AuthnBackend for Backend {
    type User = User;
    type Credentials = Credentials;
    type Error = AppError;

    async fn authenticate(
        &self,
        creds: Self::Credentials,
    ) -> Result<Option<Self::User>, Self::Error> {
        let access_token = match creds {
            Credentials::OAuthCode {
                code,
                stored_state,
                received_state,
                pkce_verifier,
            } => {
                if stored_state != received_state {
                    tracing::debug!(reason = "csrf_state_mismatch", "OAuth login rejected");
                    return Ok(None);
                }

                let token = self
                    .client
                    .exchange_code(AuthorizationCode::new(code))
                    .set_pkce_verifier(PkceCodeVerifier::new(pkce_verifier))
                    .request_async(&ReqwestClient::from(self.http_client.clone()))
                    .await
                    .context("Failed to exchange code")
                    .map_err(|err| {
                        tracing::warn!(
                            err = %format_args!("{err:#}"),
                            "Failed to exchange code for VATSIM access token"
                        );
                        AppError::Unauthorized("Invalid code".to_string())
                    })?;

                token.access_token().secret().to_string()
            }
            Credentials::AccessToken { access_token } => access_token,
        };

        let user = self.fetch_user_details(&access_token).await?;
        Ok(Some(user))
    }

    async fn get_user(&self, user_id: &UserId<Self>) -> Result<Option<Self::User>, Self::Error> {
        Ok(Some(User {
            cid: user_id.clone(),
        }))
    }
}

pub type AuthSession = axum_login::AuthSession<Backend>;

#[derive(Deserialize, Debug, Clone)]
struct ConnectUserDetails {
    data: ConnectUserDetailsData,
}

#[derive(Deserialize, Debug, Clone)]
struct ConnectUserDetailsData {
    cid: ClientId,
}

#[cfg(test)]
mod tests {
    use super::*;
    use oauth2::{AuthUrl, ClientId as OAuthClientId, TokenUrl};
    use pretty_assertions::assert_eq;
    use serde_json::json;
    use wiremock::matchers::{body_string_contains, header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn backend_for(server: &MockServer) -> Backend {
        let client = BasicClient::new(OAuthClientId::new("client".to_string()))
            .set_auth_uri(AuthUrl::new(format!("{}/authorize", server.uri())).unwrap())
            .set_token_uri(TokenUrl::new(format!("{}/token", server.uri())).unwrap());
        Backend::new(client, format!("{}/user", server.uri())).unwrap()
    }

    #[tokio::test]
    async fn authenticate_exchanges_oauth_code_for_user() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/token"))
            .and(body_string_contains("code=auth-code"))
            .and(body_string_contains("code_verifier=verifier"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "access_token": "access-token",
                "token_type": "bearer",
            })))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/user"))
            .and(header("authorization", "Bearer access-token"))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(json!({"data": {"cid": "10000001"}})),
            )
            .expect(1)
            .mount(&server)
            .await;

        let backend = backend_for(&server);

        let user = backend
            .authenticate(Credentials::OAuthCode {
                code: "auth-code".to_string(),
                stored_state: "state".to_string(),
                received_state: "state".to_string(),
                pkce_verifier: "verifier".to_string(),
            })
            .await
            .unwrap()
            .unwrap();

        assert_eq!(user.cid, ClientId::from("10000001"));
    }

    #[tokio::test]
    async fn authenticate_does_not_follow_redirects() {
        let server = MockServer::start().await;
        let redirect = ResponseTemplate::new(307).insert_header("location", "/elsewhere");
        Mock::given(path("/token"))
            .respond_with(redirect.clone())
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path("/user"))
            .respond_with(redirect)
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path("/elsewhere"))
            .respond_with(ResponseTemplate::new(200))
            .expect(0)
            .mount(&server)
            .await;
        let backend = backend_for(&server);

        let code = Credentials::OAuthCode {
            code: "auth-code".to_string(),
            stored_state: "state".to_string(),
            received_state: "state".to_string(),
            pkce_verifier: "verifier".to_string(),
        };
        assert!(backend.authenticate(code).await.is_err());

        let token = Credentials::AccessToken {
            access_token: "access-token".to_string(),
        };
        assert!(backend.authenticate(token).await.is_err());
    }
}
