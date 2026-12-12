pub mod client_page;
pub mod geo;
pub mod tabbed;

use crate::profile::tabbed::Tab;
use crate::profile::{client_page::ClientPageConfig, geo::GeoPageContainer};
use crate::vatsim::StationId;
use serde::{Deserialize, Serialize};

/// Unique identifier for a vacs profile.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Default, Serialize, Deserialize)]
#[repr(transparent)]
#[cfg_attr(feature = "schema", derive(schemars::JsonSchema))]
pub struct ProfileId(String);

/// Representation of a VACS profile.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    /// The unique identifier for this profile.
    pub id: ProfileId,

    /// How the client arranges the radio and phone pages in its main area.
    ///
    /// Only [`ProfileType::Tabbed`] profiles support a view other than [`ProfileView::Page`].
    #[serde(default)]
    pub view: ProfileView,

    /// How many direct access key columns the phone page is sized for by default when it is
    /// shown next to the radio page in the [`ProfileView::Split`] and [`ProfileView::Cycle`]
    /// views (> 0).
    ///
    /// The user can still resize the phone page; this only sets the initial width. When
    /// neither this nor [`Profile::mixed_view_radio_columns`] is set, the client sizes the
    /// phone page to its default width. At most one of the two is set, and only on
    /// [`ProfileType::Tabbed`] profiles whose view is [`ProfileView::Split`] or
    /// [`ProfileView::Cycle`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mixed_view_phone_columns: Option<u8>,

    /// How many frequency columns the radio page is sized for by default when it is shown
    /// next to the phone page in the [`ProfileView::Split`] and [`ProfileView::Cycle`] views
    /// (> 0). The phone page takes the remaining width.
    ///
    /// The user can still drag the divider; this only sets the initial width. This is the
    /// alternative to [`Profile::mixed_view_phone_columns`]: at most one of the two is set, and
    /// only on [`ProfileType::Tabbed`] profiles whose view is [`ProfileView::Split`] or
    /// [`ProfileView::Cycle`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mixed_view_radio_columns: Option<u8>,

    /// The type of profile and its associated configuration.
    #[serde(flatten)]
    pub profile_type: ProfileType,
}

/// The layout the client uses for the radio and phone pages.
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProfileView {
    /// The radio and phone pages each occupy the whole main area, one at a time.
    ///
    /// This is the only view available to [`ProfileType::Geo`] profiles.
    #[default]
    Page,

    /// The phone page can additionally be shown next to the radio page, with
    /// each layout selectable directly.
    Split,

    /// Like [`ProfileView::Split`], but the client steps through the radio page,
    /// the phone page and the combined layout in a fixed order instead of
    /// offering each one directly.
    Cycle,
}

/// The specific configuration type of a profile.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProfileType {
    /// A GEO profile with a container-based layout.
    Geo(Box<GeoPageContainer>),

    /// A tabbed profile with pages accessible via tabs.
    ///
    /// The list of tabs will always be non-empty.
    Tabbed(Vec<Tab>),
}

/// A page containing direct access keys for stations or clients.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectAccessPage {
    /// The number of rows in the grid (> 0).
    ///
    /// The default layout is optimized for 6 rows. After a seventh row is added,
    /// the space in between the rows is slightly reduced and a scrollbar might
    /// appear automatically.
    pub rows: u8,

    /// The content of the page.
    #[serde(flatten)]
    pub content: DirectAccessPageContent,
}

/// The content of a direct access page.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", untagged)]
pub enum DirectAccessPageContent {
    /// A page containing a grid of direct access keys.
    #[serde(rename_all = "camelCase")]
    Keys {
        /// The list of keys on this page.
        ///
        /// Will always be non-empty.
        keys: Vec<DirectAccessKey>,
    },
    /// A specialized client page displaying a list of online clients.
    #[serde(rename_all = "camelCase")]
    ClientPage {
        /// Configuration for the Client page.
        client_page: ClientPageConfig,
    },
}

/// A single key on a direct access page.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectAccessKey {
    /// The text label displayed on the key.
    ///
    /// Will always contain between 0 and 3 lines of text.
    #[serde(deserialize_with = "string_or_vec")]
    pub label: Vec<String>,

    /// The background color of the key, which may be overridden dynamically by state changes (e.g., incoming call). Defaults to gray if unspecified.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<CustomButtonColor>,

    /// The optional station ID associated with this key.
    ///
    /// If [`DirectAccessKey::station_id`], [`DirectAccessKey::station_ids`] and [`DirectAccessKey::page`] are `None`, the DA key will be displayed on the UI but will be non-functional.
    /// This field is mutually exclusive with [`DirectAccessKey::station_ids`] and [`DirectAccessKey::page`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub station_id: Option<StationId>,

    /// The optional stations of a conference key, called together in one call.
    ///
    /// Unlike [`DirectAccessKey::station_id`], which starts a 1:1 call with one station, this rings all listed
    /// stations at once. Holds 2 to 7 distinct station IDs. This field is mutually exclusive with
    /// [`DirectAccessKey::station_id`] and [`DirectAccessKey::page`]. Clients that predate it show the key without a
    /// function.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub station_ids: Option<Vec<StationId>>,

    /// The optional subpage associated with this key.
    ///
    /// If [`DirectAccessKey::station_id`], [`DirectAccessKey::station_ids`] and [`DirectAccessKey::page`] are `None`, the DA key will be displayed on the UI but will be non-functional.
    /// This field is mutually exclusive with [`DirectAccessKey::station_id`] and [`DirectAccessKey::station_ids`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<DirectAccessPage>,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CustomButtonColor {
    Clay,
    Blush,
    Lilac,
    Mint,
    Lavender,
    Taupe,
    Cadet,
    Steel,
    Umber,
    Lagoon,
    Snow,
    Azure,
}

pub fn string_or_vec<'de, D>(deserializer: D) -> Result<Vec<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Label {
        One(String),
        Many(Vec<String>),
    }

    Ok(match Label::deserialize(deserializer)? {
        Label::One(s) => {
            if s.trim().is_empty() {
                Vec::new()
            } else {
                vec![s]
            }
        }
        Label::Many(v) => v,
    })
}

/// Trait alias for types that can be used as a profile reference in [`ActiveProfile`].
///
/// This trait is sealed, ensuring only the appropriate types can be passed.
pub trait ProfileReference: crate::sealed::Sealed {}

impl crate::sealed::Sealed for ProfileId {}
impl ProfileReference for ProfileId {}

impl crate::sealed::Sealed for Profile {}
impl ProfileReference for Profile {}

/// Represents the currently active profile for a user session.
///
/// The active profile determines which stations are considered "relevant" and thus which
/// status updates (online/offline/handoff) are sent to the client.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "type", content = "profile")]
pub enum ActiveProfile<T: ProfileReference> {
    /// A specific, pre-defined profile is active.
    ///
    /// The client is restricted to the view defined by this profile, meaning only
    /// relevant stations and buttons configured in this profile are displayed and the
    /// appropriate station updates are sent.
    Specific(T),
    /// A custom, client-side profile selection is active.
    ///
    /// This typically corresponds to a "Show All" or "Custom" view where the set of
    /// relevant stations is determined dynamically by the client, or all stations are shown.
    Custom,
    /// No profile is currently active.
    ///
    /// In this state, the client will not receive any station updates, only general
    /// client information updates.
    #[default]
    None,
}

impl ProfileId {
    pub fn new(id: impl Into<String>) -> Self {
        Self(id.into())
    }

    #[inline]
    pub fn as_bytes(&self) -> &[u8] {
        self.0.as_bytes()
    }

    #[inline]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl std::fmt::Display for ProfileId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

impl From<String> for ProfileId {
    fn from(id: String) -> Self {
        Self(id.to_ascii_uppercase())
    }
}

impl From<&str> for ProfileId {
    fn from(id: &str) -> Self {
        Self(id.to_ascii_uppercase())
    }
}

impl AsRef<str> for ProfileId {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl std::borrow::Borrow<str> for ProfileId {
    fn borrow(&self) -> &str {
        &self.0
    }
}

impl std::borrow::Borrow<String> for ProfileId {
    fn borrow(&self) -> &String {
        &self.0
    }
}

impl std::fmt::Display for Profile {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "Profile({}, {}, {})",
            self.id, self.view, self.profile_type
        )
    }
}

impl std::fmt::Display for ProfileView {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{}",
            match self {
                ProfileView::Page => "Page",
                ProfileView::Split => "Split",
                ProfileView::Cycle => "Cycle",
            }
        )
    }
}

impl std::fmt::Display for ProfileType {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ProfileType::Geo(container) => {
                write!(f, "Geo({} nodes)", container.children.len())
            }
            ProfileType::Tabbed(tabs) => {
                let labels: Vec<String> = tabs.iter().map(|t| t.label.join("/")).collect();
                write!(f, "Tabbed([{}])", labels.join(", "))
            }
        }
    }
}

impl<T: ProfileReference + std::fmt::Display> std::fmt::Display for ActiveProfile<T> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ActiveProfile::Specific(profile) => write!(f, "Specific({profile})"),
            ActiveProfile::Custom => write!(f, "Custom"),
            ActiveProfile::None => write!(f, "None"),
        }
    }
}

impl PartialOrd for Profile {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        self.id.partial_cmp(&other.id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tabbed(view: ProfileView) -> Profile {
        Profile {
            id: ProfileId::from("EDGG_T"),
            view,
            mixed_view_phone_columns: None,
            mixed_view_radio_columns: None,
            profile_type: ProfileType::Tabbed(vec![]),
        }
    }

    #[test]
    fn profile_serializes_the_view_in_camel_case() {
        let json = serde_json::to_string(&tabbed(ProfileView::Split)).unwrap();
        assert_eq!(json, r#"{"id":"EDGG_T","view":"split","tabbed":[]}"#);
    }

    #[test]
    fn profile_without_view_deserializes_as_page() {
        let profile: Profile = serde_json::from_str(r#"{"id":"EDGG_T","tabbed":[]}"#).unwrap();
        assert_eq!(profile, tabbed(ProfileView::Page));
    }

    #[test]
    fn profile_view_round_trips_every_variant() {
        for (view, wire) in [
            (ProfileView::Page, "page"),
            (ProfileView::Split, "split"),
            (ProfileView::Cycle, "cycle"),
        ] {
            let json = serde_json::to_string(&tabbed(view)).unwrap();
            assert!(json.contains(&format!(r#""view":"{wire}""#)), "{json}");
            let parsed: Profile = serde_json::from_str(&json).unwrap();
            assert_eq!(parsed.view, view);
        }
    }

    fn key(station_id: Option<&str>, station_ids: Option<&[&str]>) -> DirectAccessKey {
        DirectAccessKey {
            label: vec!["APP".to_string()],
            color: None,
            station_id: station_id.map(StationId::from),
            station_ids: station_ids.map(|ids| ids.iter().copied().map(StationId::from).collect()),
            page: None,
        }
    }

    #[test]
    fn direct_access_key_without_station_ids_keeps_the_old_shape() {
        let wire = r#"{"label":["APP"],"stationId":"LOVV_APP"}"#;
        let parsed: DirectAccessKey = serde_json::from_str(wire).unwrap();
        assert_eq!(parsed, key(Some("LOVV_APP"), None));
        assert_eq!(serde_json::to_string(&parsed).unwrap(), wire);
    }

    #[test]
    fn direct_access_key_serializes_station_ids_in_camel_case() {
        let conference = key(None, Some(&["LOVV_APP", "LOWW_TWR"]));
        let json = serde_json::to_string(&conference).unwrap();
        assert_eq!(
            json,
            r#"{"label":["APP"],"stationIds":["LOVV_APP","LOWW_TWR"]}"#
        );
        let parsed: DirectAccessKey = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, conference);
    }

    #[test]
    fn geo_page_button_serializes_station_ids_in_camel_case() {
        let wire = r#"{"label":["APP"],"size":5.0,"stationId":"LOVV_APP"}"#;
        let parsed: geo::GeoPageButton = serde_json::from_str(wire).unwrap();
        assert_eq!(parsed.station_ids, None);
        assert_eq!(serde_json::to_string(&parsed).unwrap(), wire);

        let conference = geo::GeoPageButton {
            station_id: None,
            station_ids: Some(vec![
                StationId::from("LOVV_APP"),
                StationId::from("LOWW_TWR"),
            ]),
            ..parsed
        };
        let json = serde_json::to_string(&conference).unwrap();
        assert_eq!(
            json,
            r#"{"label":["APP"],"size":5.0,"stationIds":["LOVV_APP","LOWW_TWR"]}"#
        );
        let parsed: geo::GeoPageButton = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed, conference);
    }

    #[test]
    fn profile_serializes_mixed_view_phone_columns_in_camel_case() {
        let profile = Profile {
            mixed_view_phone_columns: Some(5),
            ..tabbed(ProfileView::Split)
        };
        let json = serde_json::to_string(&profile).unwrap();
        assert_eq!(
            json,
            r#"{"id":"EDGG_T","view":"split","mixedViewPhoneColumns":5,"tabbed":[]}"#
        );
        assert_eq!(serde_json::from_str::<Profile>(&json).unwrap(), profile);
    }

    #[test]
    fn profile_without_mixed_view_phone_columns_omits_and_defaults_it() {
        let json = serde_json::to_string(&tabbed(ProfileView::Split)).unwrap();
        assert!(!json.contains("mixedViewPhoneColumns"), "{json}");
        let profile: Profile = serde_json::from_str(r#"{"id":"EDGG_T","tabbed":[]}"#).unwrap();
        assert_eq!(profile.mixed_view_phone_columns, None);
    }

    #[test]
    fn profile_serializes_mixed_view_radio_columns_in_camel_case() {
        let profile = Profile {
            mixed_view_radio_columns: Some(2),
            ..tabbed(ProfileView::Cycle)
        };
        let json = serde_json::to_string(&profile).unwrap();
        assert_eq!(
            json,
            r#"{"id":"EDGG_T","view":"cycle","mixedViewRadioColumns":2,"tabbed":[]}"#
        );
        assert_eq!(serde_json::from_str::<Profile>(&json).unwrap(), profile);
    }
}
