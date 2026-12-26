import { registerRootComponent } from "expo";
import { getMessaging, setBackgroundMessageHandler } from "@react-native-firebase/messaging";
import { Platform } from "react-native";
import App from "./src/App";

if (Platform.OS === "android") {
  setBackgroundMessageHandler(getMessaging(), async (remoteMessage) => {
    console.log("Background FCM message received", remoteMessage.messageId ?? "(no message ID)");
  });
}

registerRootComponent(App);
