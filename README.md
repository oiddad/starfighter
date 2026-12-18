# Brick Starfighter VR — Phase 1: First Flight

A LEGO/brick-inspired Star Wars starfighter VR game for **Meta Quest 2** (and desktop browser preview), starting with **Poe Dameron's Orange/White/Blue T-70 X-Wing** in a deep-space asteroid field!

## Quick Start

From this folder (`starfighter-vr`), start the local HTTPS server:

```powershell
node scripts/dev-server.mjs
```

*(Note: Use `node scripts/dev-server.mjs` or `npm.cmd run dev` in PowerShell if script execution policy blocks `npm`.)*

The terminal will print two URLs:
- **Desktop Preview:** `https://localhost:5173`
- **Meta Quest 2 (same Wi-Fi):** `https://<your-pc-ip>:5173`

### Playing on Meta Quest 2
1. Make sure your Quest 2 is on the **same Wi-Fi network** as your PC.
2. Open the **Meta Quest Browser** and type the `https://<your-pc-ip>:5173` address printed in the terminal.
3. Tap **Advanced → Proceed** once (one-time prompt for the local self-signed HTTPS certificate).
4. Tap **ENTER VR (QUEST 2)** and grab both Touch controllers!
5. **Turn around in VR** to spot your brick-built astromech droid spinning and chirping right behind your seat!

> **Troubleshooting Wi-Fi connection:** If the Quest 2 times out connecting to your PC IP, Windows Defender Firewall may be prompting/blocking inbound port `5173` on your private network. Allowing Node.js (or port `5173` TCP) on your Private network lets the Quest connect right away.

## Controls

### Meta Quest 2 VR
- **Right Thumbstick:** Pitch & Roll (with smooth coordinated banking + comfort auto-leveling)
- **Left Thumbstick:** Throttle Up/Down & Yaw
- **Right Trigger:** Fire 4-Wingtip Laser Cannons (with haptic rumble & subtle aim lock-on!)
- **Left Trigger:** Hyper-Boost
- **Side Grip (Middle Finger):** Fire Homing Proton Torpedo (12s cooldown)
- **Left Thumbstick Click:** Hyperspace Jump (warps into a fresh sector!)
- **A / X Button:** Toggle S-Foils (X-Wing Attack Mode vs. Cruise Mode)
- **B / Y Button:** Recenter Cockpit Seat

### Desktop Preview
- **Mouse / Arrow Keys:** Steer
- **W / S:** Throttle Up / Down
- **A / D:** Roll
- **Space / Left Click:** Fire Lasers
- **Right Click / E:** Fire Homing Proton Torpedo
- **Shift:** Hyper-Boost
- **H:** Hyperspace Jump
- **1 / 2 / 3:** Switch Ship (T-70 X-Wing / TIE Fighter / RZ-1 A-Wing)
- **F:** Toggle S-Foils (X-Wing)
- **C:** Cycle Squadron Paint Schemes
- **Esc:** Open Hangar / Ship & Paint Menu

## Customizing Together With Your Son
Open `src/config/themes.ts` to add new paint schemes, change laser colors, or tweak ship speed and fire rate. Whenever you save a file while `dev-server.mjs` is running, the game rebuilds automatically — just refresh the browser!
