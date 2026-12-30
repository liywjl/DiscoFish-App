<a href="https://discofishapp.com"><img src="docs/images/hero.jpg" width="100%" alt="DiscoFish. Your music. Everyone's headphones. Three phones show a disco ball, a jellyfish and an octopus, one for each channel, while fish in headphones swim past."></a>

<h1 align="center">A silent disco from your own computer</h1>

<p align="center">
  Play anything on a Mac, Windows or Linux computer and show a QR code.<br>
  Everyone hears it in sync, on their own phone and headphones.
</p>

<p align="center">
  <a href="#download"><b>Download</b></a> &nbsp;·&nbsp;
  <a href="https://discofishapp.com/#in-action">Watch the 40-second demo</a> &nbsp;·&nbsp;
  <a href="#try-the-code">Try the code</a> &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

- **Several channels at once.** Run a main floor, disco classics and drum & bass
  side by side. Guests switch whenever they like.
- **Nothing to install on the same Wi-Fi.** Guests listen in their browser. The
  iPhone and Android app joins from anywhere.
- **No accounts, no cloud upload.** Sound goes from your computer to your guests'
  phones, end-to-end encrypted when they join with the app.
- **A look for every channel.** Pick from 20 animated themes, from Disco pearl to
  Crab rave.

<p align="center">
  <img src="docs/images/host-and-phone.webp" width="100%" alt="The DiscoFish window, with a QR code to share and three channels, next to a phone listening to the Main floor channel.">
</p>

## Download

| Download for | Needs | Can share |
| --- | --- | --- |
| [Mac, Apple silicon](https://discofishapp.com/api/downloads/latest?platform=macos-arm64&redirect=1) | macOS 13 or later | Apps, microphones, audio devices |
| [Mac, Intel](https://discofishapp.com/api/downloads/latest?platform=macos-x64&redirect=1) | macOS 13 or later | Apps, microphones, audio devices |
| [Windows](https://discofishapp.com/api/downloads/latest?platform=windows&redirect=1) | Windows 10 or later, 64-bit | Everything the computer plays |
| [Linux](https://discofishapp.com/api/downloads/latest?platform=linux&redirect=1) | 64-bit Intel or AMD, [PipeWire](electron-app/LINUX.md) | Apps, or everything the computer plays |

Guests who aren't on your Wi-Fi need the app for
[iPhone](https://apps.apple.com/app/discofish-silent-disco/id6800667857) or
[Android](https://play.google.com/store/apps/details?id=com.thabotech.discofish).

## Try the code

With [Node 24](https://nodejs.org) and [pnpm](https://pnpm.io/installation):

```sh
git clone https://github.com/liywjl/DiscoFish-App.git
cd DiscoFish-App
pnpm install
pnpm demo
```

Open the address it prints. You get three channels of made-up music and some
pretend guests, with no audio setup or permissions. `pnpm dev` starts the real
desktop app.

## How it works

```mermaid
flowchart LR
    subgraph host["Your computer"]
        sound["Any sound"] --> channels["Channels"] --> server["Audio server"]
    end
    server --> browser["<b>Phone browser</b><br>on the same Wi-Fi"]
    server --> app["<b>iPhone or Android app</b><br>from anywhere, encrypted"]

    classDef computer fill:#101c22,stroke:#00e3fd,color:#e6f2f4
    classDef phone fill:#2a1230,stroke:#ff7cf5,color:#ffeafd
    class sound,channels,server computer
    class browser,app phone
    style host fill:transparent,stroke:#6b858d
```

Every phone plays 1.5 seconds behind your computer, against the same clock. That
is what keeps a room full of headphones together. Load tests on one computer
cover 500 simulated guests, but try your own network and phones before a big
night.

[How DiscoFish works](docs/architecture.md) follows a sound all the way through.

## Contribute

Themes, bug reports, ideas and code are all welcome, and you don't need to know
anything about audio.

- [Start here](CONTRIBUTING.md): get it running, pick something to do, find your way around.
- [Draw a channel theme](electron-app/CHANNEL-THEMES.md#add-a-theme): a good first change, about 20 lines.
- [Report a bug](https://github.com/liywjl/DiscoFish-App/issues/new?template=bug_report.yml) or [suggest a feature](https://github.com/liywjl/DiscoFish-App/issues/new?template=feature_request.yml). Issues are public, so leave out pairing codes, passwords and private links.
- Found a security problem? [Tell us privately](SECURITY.md).

## License

DiscoFish is free software under the [GNU AGPL, version 3 or later](LICENSE). You
can use, change and share it, even commercially. If you give people a changed
version, or let them use one over a network, you have to offer them its source
code under the same license.

- You can also ship it through app stores: see the [app store exception](APP-STORE-EXCEPTION.md).
- [`packages/protocol`](packages/protocol) is Apache-2.0, so any program can talk to DiscoFish.
- [NOTICE](NOTICE) credits the Holepunch template that the phone app started from.
- The DiscoFish name and logo belong to this project. A changed version needs its
  own, along with its own bundle identifier and update server.
