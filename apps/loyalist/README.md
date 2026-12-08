# Loyalist (Android)

Sports alerts for fans: follow NBA teams and players, pick how loyal you are, and get notified at tip-off, on big nights and when games get close.

- The app stores settings on the phone and sends them to the Loyalist server (`web/loyalist`), which watches games and pushes alerts through Firebase Cloud Messaging.
- Firebase is started at runtime with config from `GET /api/config`, so no `google-services.json` lives in this public repo.
- Server address: `Api.BASE` in `Api.java`.
