# Changelog

## [3.2.1](https://github.com/vacs-project/vacs/compare/vacs-client-v3.2.0...vacs-client-v3.2.1) (2026-12-31)


### Bug Fixes

* **vacs-client:** keep the login across updates ([#1571](https://github.com/vacs-project/vacs/issues/1571)) ([da2aab7](https://github.com/vacs-project/vacs/commit/da2aab702458e6896121ce40694971a7e79c40b7))
* **vacs-client:** keep the mini mode corners transparent on Windows ([#1553](https://github.com/vacs-project/vacs/issues/1553)) ([911bde4](https://github.com/vacs-project/vacs/commit/911bde4beb64e3f258bea057a2e1e6ca8a7f87f0))
* **vacs-client:** unlock the keyring before replacing the cookie encryption key ([#1577](https://github.com/vacs-project/vacs/issues/1577)) ([3a856f8](https://github.com/vacs-project/vacs/commit/3a856f8c1136e4649f515aef41704ca1c38f5909))
* **vacs-client:** wait for other programs to release the exe before windows updates ([#1568](https://github.com/vacs-project/vacs/issues/1568)) ([1c515ec](https://github.com/vacs-project/vacs/commit/1c515ecd674709c9c45a9b131541ee6fbca2fa6f))

## [3.2.0](https://github.com/vacs-project/vacs/compare/vacs-client-v3.1.0...vacs-client-v3.2.0) (2026-12-22)


### Features

* **vacs-client:** add mini mode ([#1487](https://github.com/vacs-project/vacs/issues/1487)) ([a3dc196](https://github.com/vacs-project/vacs/commit/a3dc196d8873fcc8998fca2a02ef2d29d2e883d8))
* **vacs-client:** support the KWin window behavior script on Wayland ([#1488](https://github.com/vacs-project/vacs/issues/1488)) ([04a2e91](https://github.com/vacs-project/vacs/commit/04a2e91523f12dcd7c88690afc694366c925bf1d))


### Bug Fixes

* **vacs-client:** add connect timeout and descriptive request errors ([#1495](https://github.com/vacs-project/vacs/issues/1495)) ([d11f86a](https://github.com/vacs-project/vacs/commit/d11f86a95b1c3586295289c26cc21f27b63a481d))
* **vacs-client:** correct the linux package dependencies and drop the unused opus installs ([#1490](https://github.com/vacs-project/vacs/issues/1490)) ([15569db](https://github.com/vacs-project/vacs/commit/15569db55c0d56cf3dbd278abb750f23fff4f92f))
* **vacs-client:** handle unacknowledged and disconnected TrackAudio PTT ([#1503](https://github.com/vacs-project/vacs/issues/1503)) ([57c7f51](https://github.com/vacs-project/vacs/commit/57c7f519e90763344b92a331fa2f3a5b27a699ec))
* **vacs-client:** keep x11 key bindings working while another app grabs the keyboard ([#1486](https://github.com/vacs-project/vacs/issues/1486)) ([4daed2d](https://github.com/vacs-project/vacs/commit/4daed2df9a0544b9cd013b89262e2306f39c5f29))

## [3.1.0](https://github.com/vacs-project/vacs/compare/vacs-client-v3.0.1...vacs-client-v3.1.0) (2026-12-14)


### Features

* add predefined conference keys ([#1383](https://github.com/vacs-project/vacs/issues/1383)) ([6d72535](https://github.com/vacs-project/vacs/commit/6d72535e77172357f42cfdcc3f2ce5ca8d4869ca))
* **vacs-client:** mark hidden content on radio and DA pages ([#1425](https://github.com/vacs-project/vacs/issues/1425)) ([f4d096e](https://github.com/vacs-project/vacs/commit/f4d096e7793af9b1f63c382c884b979a9c72ec33))
* **vacs-client:** size the mixed view from profile column settings ([#1426](https://github.com/vacs-project/vacs/issues/1426)) ([429f3e0](https://github.com/vacs-project/vacs/commit/429f3e08742314442b58893b14c6c877fbd20864))


### Bug Fixes

* **vacs-client:** fall back to another audio device when the selected one fails to start ([#1472](https://github.com/vacs-project/vacs/issues/1472)) ([ca21ebf](https://github.com/vacs-project/vacs/commit/ca21ebf1c306a61eaee797029cffde8a646beaa2))
* **vacs-client:** set the startup auth state from the session check result ([#1481](https://github.com/vacs-project/vacs/issues/1481)) ([a21ff1a](https://github.com/vacs-project/vacs/commit/a21ff1a3d525b5d3a6a798eb885d817dbaed632d))
* **vacs-client:** stop playback when pressing END ([#1381](https://github.com/vacs-project/vacs/issues/1381)) ([71b7bf3](https://github.com/vacs-project/vacs/commit/71b7bf3a917484dce538a9bd22bd02d6a05a83ea))

## [3.0.1](https://github.com/vacs-project/vacs/compare/vacs-client-v3.0.0...vacs-client-v3.0.1) (2026-10-29)


### Bug Fixes

* **vacs-client:** restore the custom windows install location lost in 3.0.0 ([#1342](https://github.com/vacs-project/vacs/issues/1342)) ([9cbad76](https://github.com/vacs-project/vacs/commit/9cbad768d26d24dc28a21eb3c14628ac33ba0205))

## [3.0.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.8.0...vacs-client-v3.0.0) (2026-10-27)


### ⚠ BREAKING CHANGES

* add ad-hoc conference calls with up to eight participants ([#1135](https://github.com/vacs-project/vacs/issues/1135))

### Features

* add ad-hoc conference calls with up to eight participants ([#1135](https://github.com/vacs-project/vacs/issues/1135)) ([d6c582c](https://github.com/vacs-project/vacs/commit/d6c582ccb34d36041a7584acd946e76b2e91382e))
* **vacs-client:** allow looping custom ring sounds until answered ([#1302](https://github.com/vacs-project/vacs/issues/1302)) ([1febf2d](https://github.com/vacs-project/vacs/commit/1febf2da023c023994f884fd3583c7a10e5db76b))
* **vacs-client:** end active call when accepting an incoming one ([#1301](https://github.com/vacs-project/vacs/issues/1301)) ([9a9e622](https://github.com/vacs-project/vacs/commit/9a9e622eab84b33429faf4df64ba508b4a225f1f))
* **vacs-server:** log flat json events per the logging policy ([#1282](https://github.com/vacs-project/vacs/issues/1282)) ([7ea9780](https://github.com/vacs-project/vacs/commit/7ea97809eda1f9d487e85e84b43ce59dfe8ee80d))


### Bug Fixes

* **vacs-client:** apply volume changes to participant join/left sounds ([#1235](https://github.com/vacs-project/vacs/issues/1235)) ([e97c1d4](https://github.com/vacs-project/vacs/commit/e97c1d411d349e5725a77c7552c74530a77bbfef))
* **vacs-client:** re-render the radio page when a station is added, removed or updated ([#1238](https://github.com/vacs-project/vacs/issues/1238)) ([b7d013d](https://github.com/vacs-project/vacs/commit/b7d013de6878ec8402aa02260b76f9b955edc9ae))
* **vacs-client:** release a remote input level meter user only if one was added ([#1236](https://github.com/vacs-project/vacs/issues/1236)) ([cf59684](https://github.com/vacs-project/vacs/commit/cf59684ca029eaf7d62769362b9a951a9eba0925))
* **vacs-client:** rename the client binary to vacs to match the app name ([#1276](https://github.com/vacs-project/vacs/issues/1276)) ([80b655e](https://github.com/vacs-project/vacs/commit/80b655ea5fe8133194dd6fa1fcee29c2cdc7c182))
* **vacs-client:** restore the correct window size on linux ([#1279](https://github.com/vacs-project/vacs/issues/1279)) ([7d51aba](https://github.com/vacs-project/vacs/commit/7d51aba221b6af248f7a787db815da5902cfe81c))
* **vacs-client:** show warning when trackaudio is not connected to voice ([#1281](https://github.com/vacs-project/vacs/issues/1281)) ([32002a5](https://github.com/vacs-project/vacs/commit/32002a56a668e25ab0b0422145a5a02c2c328f4c))
* **vacs-client:** stop the split view divider showing through other pages ([#1335](https://github.com/vacs-project/vacs/issues/1335)) ([072ae30](https://github.com/vacs-project/vacs/commit/072ae30be112e20358bdfbfef8a6c50774b1a7a0))
* **vacs-webrtc:** register the remote track handler before negotiation ([#1258](https://github.com/vacs-project/vacs/issues/1258)) ([6628de1](https://github.com/vacs-project/vacs/commit/6628de1d5a1c49b2d75b48e0394dcca804a053cd))

## [2.8.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.7.0...vacs-client-v2.8.0) (2026-09-21)


### Features

* **vacs-client:** add a say again key binding ([#1175](https://github.com/vacs-project/vacs/issues/1175)) ([7e4e744](https://github.com/vacs-project/vacs/commit/7e4e7440308827181f94d76e0d47199fabd1d7b3))
* **vacs-client:** add split and cycle profile views ([#1172](https://github.com/vacs-project/vacs/issues/1172)) ([9e752e3](https://github.com/vacs-project/vacs/commit/9e752e3193549bcf9d8e5f9a926ca20e97d00f75))
* **vacs-client:** allow custom wav ring sounds for incoming calls ([#1174](https://github.com/vacs-project/vacs/issues/1174)) ([c967dc8](https://github.com/vacs-project/vacs/commit/c967dc8961065374549c538b863b209ac646fc89))

## [2.7.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.6.0...vacs-client-v2.7.0) (2026-09-11)


### Features

* **vacs-client:** add SAY AGAIN function key to replay the last radio transmission ([#1147](https://github.com/vacs-project/vacs/issues/1147)) ([856c424](https://github.com/vacs-project/vacs/commit/856c424353198b6236b789d8248a4f6e677ee47c))


### Bug Fixes

* **vacs-client:** keep the selected clip highlighted when a new recording arrives ([856c424](https://github.com/vacs-project/vacs/commit/856c424353198b6236b789d8248a4f6e677ee47c))
* **vacs-client:** pass deep link urls through the linux desktop entry ([#1145](https://github.com/vacs-project/vacs/issues/1145)) ([64d2ac8](https://github.com/vacs-project/vacs/commit/64d2ac849e3bcc5e5ab79d0a5bef3c57c67109a2))
* **vacs-client:** skip early tasks that race the app state setup ([#1099](https://github.com/vacs-project/vacs/issues/1099)) ([f77f7bb](https://github.com/vacs-project/vacs/commit/f77f7bb2366b0f7c33c3b4a3ebf6396b35c0240e))
* **vacs-client:** start on Wayland desktops without a global shortcuts portal ([#1148](https://github.com/vacs-project/vacs/issues/1148)) ([a971692](https://github.com/vacs-project/vacs/commit/a971692a6d44f30d9d52b31d093d9eb2c326f52e))

## [2.6.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.5.1...vacs-client-v2.6.0) (2026-08-11)


### Features

* **vacs-client:** add joystick support ([#1024](https://github.com/vacs-project/vacs/issues/1024)) ([3a8f911](https://github.com/vacs-project/vacs/commit/3a8f911862f0a1b91d3c4ebbebacae3c9a7edf3f))
* **vacs-client:** add X11 keybind listener and emitter ([#1026](https://github.com/vacs-project/vacs/issues/1026)) ([e6a7205](https://github.com/vacs-project/vacs/commit/e6a7205e79b017582f443f7a99cbecae3f2fbc0e))
* **vacs-client:** reconnect calls via relay when inbound media stalls ([#1023](https://github.com/vacs-project/vacs/issues/1023)) ([d264512](https://github.com/vacs-project/vacs/commit/d264512584f703e2964e6f224f2bf861a6f4a73d))


### Bug Fixes

* **vacs-client:** apply WebKit rendering workarounds on X11 too ([e6a7205](https://github.com/vacs-project/vacs/commit/e6a7205e79b017582f443f7a99cbecae3f2fbc0e))
* **vacs-client:** fix inconsistent border for disabled gray button ([#1096](https://github.com/vacs-project/vacs/issues/1096)) ([9599ddd](https://github.com/vacs-project/vacs/commit/9599ddd0bf6595095947a9e6cf42afc99db45b51))
* **vacs-client:** recover from stuck TrackAudio radio transmissions ([#1076](https://github.com/vacs-project/vacs/issues/1076)) ([da0f9ef](https://github.com/vacs-project/vacs/commit/da0f9eff81c3ca351a733e71e2a80ad4fa26af53))
* **vacs-client:** register Wayland portal shortcuts reliably and resolve the radio PTT fallback at runtime ([#1078](https://github.com/vacs-project/vacs/issues/1078)) ([a5dc3d2](https://github.com/vacs-project/vacs/commit/a5dc3d220264a195df1c254d97a19a22f2f3d21d))
* **vacs-client:** stop radio TX when the keybind engine is reconfigured ([#1079](https://github.com/vacs-project/vacs/issues/1079)) ([11fd604](https://github.com/vacs-project/vacs/commit/11fd604b0166e4562b9595900a3f90b8015ca059))

## [2.5.1](https://github.com/vacs-project/vacs/compare/vacs-client-v2.5.0...vacs-client-v2.5.1) (2026-07-28)


### Bug Fixes

* **vacs-audio:** handle transient cpal Xrun errors gracefully ([57a6535](https://github.com/vacs-project/vacs/commit/57a65356d18c0b89fd89f24e2d5dc9a776c1a722))
* **vacs-client:** fix startup failure on multi-channel devices under Windows ([c49e666](https://github.com/vacs-project/vacs/commit/c49e666049463a0724375981deeedc7f288201b6))
* **vacs-client:** handle Windows default audio device switches gracefully ([7faa355](https://github.com/vacs-project/vacs/commit/7faa355ce103b6ac6283936861b3b0f73f522c2d))
* **vacs-client:** only end calls if output audio device fails ([72284aa](https://github.com/vacs-project/vacs/commit/72284aaf6f17253b54ca4e2ab2e57ce0878c3a74))

## [2.5.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.4.0...vacs-client-v2.5.0) (2026-07-20)


### Features

* **vacs-audio:** enable native pipewire support on Linux ([1ad6051](https://github.com/vacs-project/vacs/commit/1ad6051eb69be3e5bd292b54894f73471f09dbd5))
* **vacs-client:** decouple radio integration from call mic mode ([#997](https://github.com/vacs-project/vacs/issues/997)) ([cbd4d02](https://github.com/vacs-project/vacs/commit/cbd4d0296f02ff71ac7ae91ec8a2a7a04c40152a))
* **vacs-client:** implement AudioForVatsim playback recorder ([#1000](https://github.com/vacs-project/vacs/issues/1000)) ([26a11fd](https://github.com/vacs-project/vacs/commit/26a11fd880a617795a591a5975056e611b886a6e))


### Bug Fixes

* **vacs-client:** fix incorrect radio prio state when PTT is held across calls ([cbd4d02](https://github.com/vacs-project/vacs/commit/cbd4d0296f02ff71ac7ae91ec8a2a7a04c40152a))
* **vacs-client:** prevent remote store sync from clobbering desktop state on client connect ([2cc8cf7](https://github.com/vacs-project/vacs/commit/2cc8cf7bd89edc6bc4b28da20fb639359a585836))

## [2.4.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.3.0...vacs-client-v2.4.0) (2026-06-16)


### Features

* **vacs-client:** add fast couple functionality ([#925](https://github.com/vacs-project/vacs/issues/925)) ([a88d7e0](https://github.com/vacs-project/vacs/commit/a88d7e073a9d3dfca36f4053cfd63007e936f403))
* **vacs-client:** add nsis uninstaller icon and header ([98a0461](https://github.com/vacs-project/vacs/commit/98a046109130d6c1582cd164e43d0ac7cbbafbc6))
* **vacs-client:** add playback of TrackAudio radio transmissions ([#900](https://github.com/vacs-project/vacs/issues/900)) ([8b8faeb](https://github.com/vacs-project/vacs/commit/8b8faeb8b406967350b38502f1980608ca2cad4f))


### Bug Fixes

* **vacs-client:** fix sync logic and optimize settings store ([#911](https://github.com/vacs-project/vacs/issues/911)) ([9d3f9b6](https://github.com/vacs-project/vacs/commit/9d3f9b6a008603ef330cfa55b4d5ef7e91ad30b6))
* **vacs-client:** fix volume preview playing on the wrong device ([#867](https://github.com/vacs-project/vacs/issues/867)) ([9828d52](https://github.com/vacs-project/vacs/commit/9828d5295bb04f9efbbdfaa21cc320fe71508ff3))
* **vacs-client:** prevent page navigation when opening/closing menus ([#878](https://github.com/vacs-project/vacs/issues/878)) ([f1ad337](https://github.com/vacs-project/vacs/commit/f1ad337d3d70df5481510d93dfd009a85aff70c7))
* **vacs-client:** update button border colors for better contrast ([#850](https://github.com/vacs-project/vacs/issues/850)) ([8bc077c](https://github.com/vacs-project/vacs/commit/8bc077c3247e334f1724fb171f20d7de675b3e40))
* **vacs-client:** update callsign regex to allow ATIS suffix while adding radio stations ([#903](https://github.com/vacs-project/vacs/issues/903)) ([c58169d](https://github.com/vacs-project/vacs/commit/c58169dd42f7ca6652950979edb7fd48a92e3797))
* **vacs-client:** use correct directory of local app data on Windows ([#922](https://github.com/vacs-project/vacs/issues/922)) ([02a9f71](https://github.com/vacs-project/vacs/commit/02a9f713f5ec5c70600ed0faa1146cc885d7e5bf))

## [2.3.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.2.0...vacs-client-v2.3.0) (2026-04-29)


### Features

* **vacs-client:** add trackaudio radio page ([#755](https://github.com/vacs-project/vacs/issues/755)) ([9e00ab8](https://github.com/vacs-project/vacs/commit/9e00ab8fbbb421824990d13a0f5440a812422fd1))
* **vacs-client:** track call status in call history list ([#776](https://github.com/vacs-project/vacs/issues/776)) ([4b4221d](https://github.com/vacs-project/vacs/commit/4b4221dca93f5732f476c586bdb89c5b0f2ce57a))


### Bug Fixes

* **vacs-client:** add cpl button to tabbed layout ([#800](https://github.com/vacs-project/vacs/issues/800)) ([69c309a](https://github.com/vacs-project/vacs/commit/69c309ad0c587fdd3800dd7b9fa1a8c7b49713e3))
* **vacs-client:** fix device switch mismatch in playback error handling ([#779](https://github.com/vacs-project/vacs/issues/779)) ([9a1ec97](https://github.com/vacs-project/vacs/commit/9a1ec9737e6dd72cf82b3185d535d07357274bed))
* **vacs-client:** fix initial position default source ([#757](https://github.com/vacs-project/vacs/issues/757)) ([005ab1d](https://github.com/vacs-project/vacs/commit/005ab1de71cbfbdd7a98f91b6c9873c4b60f0177))
* **vacs-client:** fix random UI freezes under Wayland ([#747](https://github.com/vacs-project/vacs/issues/747)) ([0cf8f81](https://github.com/vacs-project/vacs/commit/0cf8f819809dd140a60e00f577e23b2d96ae6839))
* **vacs-client:** fix remote call display sync after error ([#777](https://github.com/vacs-project/vacs/issues/777)) ([814e37c](https://github.com/vacs-project/vacs/commit/814e37c6e977941fce2294c2e980a17395109591))
* **vacs-client:** fix subpage button color ([#771](https://github.com/vacs-project/vacs/issues/771)) ([be4050b](https://github.com/vacs-project/vacs/commit/be4050b1ada7449f1094ab67ea91d6bcf7a956c7))
* **vacs-client:** play call end sound when WebRTC peer disconnects ([#778](https://github.com/vacs-project/vacs/issues/778)) ([99d4821](https://github.com/vacs-project/vacs/commit/99d48212e3583571247e5e5b28ac0f193e8d1367))
* **vacs-client:** use position default source if stations refresh and no default source set ([005ab1d](https://github.com/vacs-project/vacs/commit/005ab1de71cbfbdd7a98f91b6c9873c4b60f0177))

## [2.2.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.1.0...vacs-client-v2.2.0) (2026-04-12)


### Features

* add custom button colors ([#707](https://github.com/vacs-project/vacs/issues/707)) ([b8b91ca](https://github.com/vacs-project/vacs/commit/b8b91ca6648c905e0f0385fa057c627151952952))
* add snow and azure custom button color ([#711](https://github.com/vacs-project/vacs/issues/711)) ([0f85d53](https://github.com/vacs-project/vacs/commit/0f85d53fe61a53addf894fef16382c486e746a38))
* update to latest cpal version with device ID handling ([#696](https://github.com/vacs-project/vacs/issues/696)) ([01ff105](https://github.com/vacs-project/vacs/commit/01ff105d50c40ccfaf7ae2c212f318e67df15360))
* **vacs-client:** add close button to settings and telephone page ([#736](https://github.com/vacs-project/vacs/issues/736)) ([a81082d](https://github.com/vacs-project/vacs/commit/a81082d4db3c6def6151540695ad740f2e9eaf42))
* **vacs-client:** add optional speaker device for chime and ui sounds ([#712](https://github.com/vacs-project/vacs/issues/712)) ([6041c88](https://github.com/vacs-project/vacs/commit/6041c8802b7cc9175e2270d8901b9917aaf3473f))
* **vacs-client:** improve list scroll ([#714](https://github.com/vacs-project/vacs/issues/714)) ([98886ea](https://github.com/vacs-project/vacs/commit/98886ea45a5298ce59d73e7aaa1fb1c1b3c46442))


### Bug Fixes

* **vacs-client:** remove vitest globals and cleanup test setup ([195155a](https://github.com/vacs-project/vacs/commit/195155a2086f52eaffe22202ec3223b20c63080a))

## [2.1.0](https://github.com/vacs-project/vacs/compare/vacs-client-v2.0.0...vacs-client-v2.1.0) (2026-03-24)


### Features

* allow assignment of station ID to geo page button ([#641](https://github.com/vacs-project/vacs/issues/641)) ([8331800](https://github.com/vacs-project/vacs/commit/8331800cca0becdec44312c7a0e5aa29594e0dc1))
* automatically set default call source for position ([#650](https://github.com/vacs-project/vacs/issues/650)) ([3e3f2e5](https://github.com/vacs-project/vacs/commit/3e3f2e51fe459aa97714071e1f3edc617f5b64b5))
* **vacs-client:** add remote control ([#614](https://github.com/vacs-project/vacs/issues/614)) ([149a245](https://github.com/vacs-project/vacs/commit/149a2458b01a19c1115120d8d0e800e714954fe4))
* **vacs-client:** add zen modes to clock ([#678](https://github.com/vacs-project/vacs/issues/678)) ([f2e67cf](https://github.com/vacs-project/vacs/commit/f2e67cfbb10e404d8d11363bf9e1d8ecc4c3561b))
* **vacs-client:** sort telephone directory by position ID ([#656](https://github.com/vacs-project/vacs/issues/656)) ([d0844a2](https://github.com/vacs-project/vacs/commit/d0844a2faacc3373b06324e8feabead6d5084bd4))
* **vacs-server:** extend metrics to include call routing and coverage ([#624](https://github.com/vacs-project/vacs/issues/624)) ([e60a0a3](https://github.com/vacs-project/vacs/commit/e60a0a3a3cb5f029dfb6e2a0daf68e28ba28e424))


### Bug Fixes

* display seconds instead of current day in clock ([#605](https://github.com/vacs-project/vacs/issues/605)) ([3823760](https://github.com/vacs-project/vacs/commit/382376012c432cc8d028c34daf1ba93090c68548))
* move third party licenses bundling to release config ([#602](https://github.com/vacs-project/vacs/issues/602)) ([b2627da](https://github.com/vacs-project/vacs/commit/b2627daed01f5aad466b19b179b09ec0b77869a6))
* terminate session before reconnecting on connection loss ([#640](https://github.com/vacs-project/vacs/issues/640)) ([4e3f03e](https://github.com/vacs-project/vacs/commit/4e3f03ef0d77ff76b8d800ff429b9f981d60bb5c))
* **vacs-client:** fix duplicate clients after VATSIM sync ([#625](https://github.com/vacs-project/vacs/issues/625)) ([24562be](https://github.com/vacs-project/vacs/commit/24562bed438517d3182addbd9900aa656d7a6968))
* **vacs-client:** prioritize outgoing over incoming call state for phone button ([#631](https://github.com/vacs-project/vacs/issues/631)) ([d355383](https://github.com/vacs-project/vacs/commit/d355383f0f4756e4a141768828d77c80127e6458))
* **vacs-client:** terminate session before reconnecting on connection loss ([4e3f03e](https://github.com/vacs-project/vacs/commit/4e3f03ef0d77ff76b8d800ff429b9f981d60bb5c))
* **vacs-server:** correct station handoff handling in coverage state sync ([#630](https://github.com/vacs-project/vacs/issues/630)) ([5ed1aae](https://github.com/vacs-project/vacs/commit/5ed1aae0782454f001e2374c29a3c8de92442f99))

## [2.0.0](https://github.com/vacs-project/vacs/compare/vacs-client-v1.3.1...vacs-client-v2.0.0) (2026-03-02)


### ⚠ BREAKING CHANGES

* implement station coverage calculations and calling ([#452](https://github.com/vacs-project/vacs/issues/452))
* overhaul UI with geo/tabbed layout and station-based calling ([#531](https://github.com/vacs-project/vacs/issues/531))

### Features

* add priority calls ([#504](https://github.com/vacs-project/vacs/issues/504)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* implement station coverage calculations and calling ([#452](https://github.com/vacs-project/vacs/issues/452)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* overhaul UI with geo/tabbed layout and station-based calling ([#531](https://github.com/vacs-project/vacs/issues/531)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-client:** add call start and end sounds ([#505](https://github.com/vacs-project/vacs/issues/505)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-client:** add keybind for toggling radio prio ([#500](https://github.com/vacs-project/vacs/issues/500)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-client:** add window zoom hotkeys ([#522](https://github.com/vacs-project/vacs/issues/522)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-client:** implement telephone directory ([#490](https://github.com/vacs-project/vacs/issues/490)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))


### Bug Fixes

* **vacs-client:** fix client page config rendering ([#557](https://github.com/vacs-project/vacs/issues/557)) ([a32b781](https://github.com/vacs-project/vacs/commit/a32b781faa715b535ef89671cfdd04138e48bc00))
* **vacs-client:** fix error while switching to exclusive audio device ([#498](https://github.com/vacs-project/vacs/issues/498)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-client:** prevent call queue from shrinking ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))
* **vacs-server:** fix coverage calculations for VATSIM-only positions ([#550](https://github.com/vacs-project/vacs/issues/550)) ([5276570](https://github.com/vacs-project/vacs/commit/52765707c9a82b373affc5371dda7ef4ab2f7977))
* **vacs-server:** ignore datafeed SUP connection ([#480](https://github.com/vacs-project/vacs/issues/480)) ([384131b](https://github.com/vacs-project/vacs/commit/384131bf18dbe8240602d6f4e0b226fb04effdf3))

## [1.3.1](https://github.com/vacs-project/vacs/compare/vacs-client-v1.3.0...vacs-client-v1.3.1) (2025-12-29)


### Bug Fixes

* **vacs-client:** detect XDG global shortcut portal availability on Wayland ([#380](https://github.com/vacs-project/vacs/issues/380)) ([939ad28](https://github.com/vacs-project/vacs/commit/939ad282f84ff56ce7533921d1b849606f1a96f5))
* **vacs-client:** fix input level meter preventing device switch ([#379](https://github.com/vacs-project/vacs/issues/379)) ([91720ff](https://github.com/vacs-project/vacs/commit/91720ffb248e355dfab764a7884d7e240516d42b))

## [1.3.0](https://github.com/vacs-project/vacs/compare/vacs-client-v1.2.0...vacs-client-v1.3.0) (2025-12-18)


### Features

* **vacs-audio:** add input level meter flag to capture stream ([16be9da](https://github.com/vacs-project/vacs/commit/16be9da1660432feeeac88b42599c19c8911994d))
* **vacs-client:** add call control keybinds ([#337](https://github.com/vacs-project/vacs/issues/337)) ([c26e4e9](https://github.com/vacs-project/vacs/commit/c26e4e92c8848c7b340492b4f14bf5c896d5efc2))
* **vacs-client:** add extra stations config parsing ([#341](https://github.com/vacs-project/vacs/issues/341)) ([b903c3b](https://github.com/vacs-project/vacs/commit/b903c3b8091f6fb16e9358d71c99a844836ae447))
* **vacs-client:** auto-start input level meter when opening settings ([#332](https://github.com/vacs-project/vacs/issues/332)) ([16be9da](https://github.com/vacs-project/vacs/commit/16be9da1660432feeeac88b42599c19c8911994d))
* **vacs-client:** open changelog when clicking on version or update available ([28cfed1](https://github.com/vacs-project/vacs/commit/28cfed18dec5a5b78f4f5803fe7de0822f4801fd))
* **vacs-client:** open changelog when clicking on version or update available ([#352](https://github.com/vacs-project/vacs/issues/352)) ([28cfed1](https://github.com/vacs-project/vacs/commit/28cfed18dec5a5b78f4f5803fe7de0822f4801fd))
* **vacs-client:** split settings page into multiple tabs ([d007558](https://github.com/vacs-project/vacs/commit/d007558e6b51929a4576f92d0a6a477bbe7defbd))


### Bug Fixes

* **vacs-client:** fix other group DA nav key color ([16be9da](https://github.com/vacs-project/vacs/commit/16be9da1660432feeeac88b42599c19c8911994d))

## [1.2.0](https://github.com/vacs-project/vacs/compare/vacs-client-v1.1.0...vacs-client-v1.2.0) (2025-12-11)


### Features

* **vacs-client:** add client ignore list ([#295](https://github.com/vacs-project/vacs/issues/295)) ([4af900d](https://github.com/vacs-project/vacs/commit/4af900dafd38baa0845bb834ea05a0515713800b))
* **vacs-client:** add option for hiding frequencies on DA keys ([#298](https://github.com/vacs-project/vacs/issues/298)) ([fd6c5af](https://github.com/vacs-project/vacs/commit/fd6c5af951abb85c1e5960b44217942d1df36a4c))
* **vacs-client:** add station grouping ([#308](https://github.com/vacs-project/vacs/issues/308)) ([cc0dc44](https://github.com/vacs-project/vacs/commit/cc0dc44db1004bddff0866ac60f27d1de01e7189))
* **vacs-client:** add TrackAudio radio integration ([#294](https://github.com/vacs-project/vacs/issues/294)) ([40399ed](https://github.com/vacs-project/vacs/commit/40399ed64398e05deb9dbc3fe7edb9dffd218a1b))
* **vacs-client:** add Wayland keybind listener support ([#282](https://github.com/vacs-project/vacs/issues/282)) ([b1590d2](https://github.com/vacs-project/vacs/commit/b1590d22d008c18450fcc9a0528e7aa0fdb6fbe5))


### Bug Fixes

* **vacs-client:** change time in call list to show UTC ([#299](https://github.com/vacs-project/vacs/issues/299)) ([1d31e66](https://github.com/vacs-project/vacs/commit/1d31e662fec61d68162b72844dcfafe1fa6021b3))
* **vacs-client:** cleanup frontent state when call invite is rate limited ([e211361](https://github.com/vacs-project/vacs/commit/e211361371fe040c1da914b1393d5e09c814e14c)), closes [#234](https://github.com/vacs-project/vacs/issues/234)
* **vacs-client:** fix blocking message dialog on macos ([8ee4ead](https://github.com/vacs-project/vacs/commit/8ee4ead1f84d737fc741a2768c0551b9f538b991))
* **vacs-client:** fix mission page overflow ([#276](https://github.com/vacs-project/vacs/issues/276)) ([ac8d63b](https://github.com/vacs-project/vacs/commit/ac8d63bd5459925a8e57df74793e94253440407d))
* **vacs-client:** fix restored position in fullscreen upon startup ([c04a7cd](https://github.com/vacs-project/vacs/commit/c04a7cded84b9575e06e3b6e7943a78555861354)), closes [#270](https://github.com/vacs-project/vacs/issues/270)
* **vacs-client:** fix TrackAudio radio integration failing to init without endpoint ([#313](https://github.com/vacs-project/vacs/issues/313)) ([77d6c14](https://github.com/vacs-project/vacs/commit/77d6c14ac021db9c83fec875b17b0b8173a44b7e))
* **vacs-client:** fix window state update storing incorrect window size and position ([#326](https://github.com/vacs-project/vacs/issues/326)) ([bd45bcb](https://github.com/vacs-project/vacs/commit/bd45bcb9051433cefef7abb30304b99d0aa7aa50))
* **vacs-client:** move window state restore back to frontend ready command ([6d752e9](https://github.com/vacs-project/vacs/commit/6d752e9b87c39e3603a4f7cffdd1e730163a246c))

## [1.1.0](https://github.com/vacs-project/vacs/compare/vacs-client-v1.0.0...vacs-client-v1.1.0) (2025-11-30)


### Features

* provide TURN servers for traversing restrictive networks ([#248](https://github.com/vacs-project/vacs/issues/248)) ([e4b8b91](https://github.com/vacs-project/vacs/commit/e4b8b91320fd6d072ef4ba1c98de56ad14c8dcfe))
* **vacs-client:** add profile select to mission page ([ad36dc5](https://github.com/vacs-project/vacs/commit/ad36dc55e2e42619eff9c0163e869f64910998bb))
* **vacs-client:** add station filter and aliasing ([#233](https://github.com/vacs-project/vacs/issues/233)) ([ad36dc5](https://github.com/vacs-project/vacs/commit/ad36dc55e2e42619eff9c0163e869f64910998bb))
* **vacs-client:** implement dial pad functionality ([#231](https://github.com/vacs-project/vacs/issues/231)) ([3e6b03d](https://github.com/vacs-project/vacs/commit/3e6b03d573ce8e2fb1816177da5ca750cc3a8fe1))
* **vacs-client:** Implement Fullscreen functionality ([#223](https://github.com/vacs-project/vacs/issues/223)) ([288965e](https://github.com/vacs-project/vacs/commit/288965e95c683b46d4b9d15aeb74d8207416561f))
* **vacs-client:** load ICE config after signaling connect ([e4b8b91](https://github.com/vacs-project/vacs/commit/e4b8b91320fd6d072ef4ba1c98de56ad14c8dcfe))
* **vacs-server:** implement GitHub release catalog ([#258](https://github.com/vacs-project/vacs/issues/258)) ([6dac184](https://github.com/vacs-project/vacs/commit/6dac18498899760e654fe7485bce4944a8a723ac))
* **vacs-webrtc:** use shared IceConfig types ([e4b8b91](https://github.com/vacs-project/vacs/commit/e4b8b91320fd6d072ef4ba1c98de56ad14c8dcfe))


### Bug Fixes

* **vacs-client:** remove spammy updater progress log ([6dac184](https://github.com/vacs-project/vacs/commit/6dac18498899760e654fe7485bce4944a8a723ac))

## [1.0.0](https://github.com/vacs-project/vacs/compare/vacs-client-v0.4.0...vacs-client-v1.0.0) (2025-11-14)


### Bug Fixes

* **vacs-client:** fix DA key overflow and sorting ([#204](https://github.com/vacs-project/vacs/issues/204)) ([c1b2da5](https://github.com/vacs-project/vacs/commit/c1b2da5e39126b033fa24251eb725001c244080a))

## [0.4.0](https://github.com/vacs-project/vacs/compare/vacs-client-v0.3.0...vacs-client-v0.4.0) (2025-11-12)


### Features

* implement basic rate limiting ([e814366](https://github.com/vacs-project/vacs/commit/e814366e4aeb96b7ea7f825f661bc2b8d03e3c64))
* **vacs-client:** add auto-hangup for unanswered calls ([4f32f22](https://github.com/vacs-project/vacs/commit/4f32f22877371eaa10045f94d664aa1a81afcee3))
* **vacs-client:** add keybind requirements to macos app info ([32a5508](https://github.com/vacs-project/vacs/commit/32a55083594c192ced098aef8c5d8a3496686e11))
* **vacs-client:** add macos keybinds emitter runtime ([7ed239f](https://github.com/vacs-project/vacs/commit/7ed239f2d4f94265e7a590c1f2923ca939646ebb))
* **vacs-client:** add macos keybinds listener runtime ([1be1cdf](https://github.com/vacs-project/vacs/commit/1be1cdf3b257086c03c621c5109718eae1c5397a))
* **vacs-client:** customize nsis installer ([abf4bb0](https://github.com/vacs-project/vacs/commit/abf4bb04ca16c75128514a2750595c5498689f99))
* **vacs-client:** increase default auto hangup timeout to 60s ([e03fa84](https://github.com/vacs-project/vacs/commit/e03fa848600756f1809872491d06101b0e3d6bd6))
* **vacs-client:** prevent default browser shortcuts ([24ac82f](https://github.com/vacs-project/vacs/commit/24ac82fc2e59fb7670c610c1c1a5e8e374057629))


### Bug Fixes

* **vacs-client:** add microphone access request for macos ([7a88e9b](https://github.com/vacs-project/vacs/commit/7a88e9b092861f71285041a10cc528a49967eadb))
* **vacs-client:** fix app icon size for macos ([cb9aa81](https://github.com/vacs-project/vacs/commit/cb9aa81baeca819eb07e2bb7a53039907b0fdc60))
* **vacs-client:** fix call queue and DA key labels ([22f350b](https://github.com/vacs-project/vacs/commit/22f350b120e591ea7e6a5e08f562b989e69feee3))
* **vacs-client:** fix deep link handling for macos ([6a2fc95](https://github.com/vacs-project/vacs/commit/6a2fc95a96cbe2844d7fb031f5ba824162c47ad1))
* **vacs-client:** fix default window size for macos ([97de5dd](https://github.com/vacs-project/vacs/commit/97de5dd4444b5f468b3b4508b82cc4b4d53c11d6))
* **vacs-client:** fix font synthesis for macos ([46c09d8](https://github.com/vacs-project/vacs/commit/46c09d85e6b6f375c6785270ae89e4c2cfa54a72))
* **vacs-client:** fix login page loading state ([75b812f](https://github.com/vacs-project/vacs/commit/75b812fd58a0c4a3cc653231c18fe271aff920a4))
* **vacs-client:** fix login page loading state ([4813ebd](https://github.com/vacs-project/vacs/commit/4813ebd0d1feaaa66e743fcc80989f168a49e811))
* **vacs-client:** fix macos select height ([02b3576](https://github.com/vacs-project/vacs/commit/02b35767ae07ac914c6e764ac9cc1feaa6376c74))
* **vacs-client:** fix remove peer behaviour in frontend state ([c37d3b9](https://github.com/vacs-project/vacs/commit/c37d3b99fc4ba1a615a019dc78ddbd59d12e734f))
* **vacs-client:** fix unavailable keybinds settings ui ([6e692ae](https://github.com/vacs-project/vacs/commit/6e692ae061bbbc185dfedcc2eece28cd65339ee6))
