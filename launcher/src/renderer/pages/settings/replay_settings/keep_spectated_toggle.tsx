import { Toggle } from "@/components/form/toggle";
import { useKeepSpectatedGames } from "@/lib/hooks/use_settings";

import { SettingItem } from "../setting_item_section";

/** Keep the games watched with Spectate (on by default) */
export const KeepSpectatedToggle = () => {
  const [keep, setKeep] = useKeepSpectatedGames();
  return (
    <SettingItem>
      <Toggle
        value={keep}
        onChange={(checked) => void setKeep(checked)}
        label="Keep games I spectate"
        description="Save the games you watch with Spectate in your replays folder (under SlippWii/Friends). Off: they are deleted once each game ends and when you stop spectating."
      />
    </SettingItem>
  );
};
