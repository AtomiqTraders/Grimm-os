import QtQuick 2.0
import calamares.slideshow 1.0

Presentation {
    id: presentation
    function nextSlide() { presentation.goToNextSlide(); }
    Timer { interval: 7000; running: presentation.activatedInCalamares; repeat: true; onTriggered: nextSlide() }

    Slide {
        Rectangle { anchors.fill: parent; color: "#08070d" }
        Image { source: "welcome.png"; anchors.top: parent.top; anchors.horizontalCenter: parent.horizontalCenter; fillMode: Image.PreserveAspectFit; width: parent.width }
        Text { anchors.bottom: parent.bottom; anchors.bottomMargin: 30; anchors.horizontalCenter: parent.horizontalCenter; width: parent.width * 0.8
               color: "#ebe9f3"; font.pixelSize: 18; wrapMode: Text.WordWrap; horizontalAlignment: Text.AlignHCenter
               text: "Dream. Focus. Execute. Grimm OS is being installed." }
    }
    Slide {
        Rectangle { anchors.fill: parent; color: "#08070d" }
        Text { anchors.centerIn: parent; width: parent.width * 0.8; color: "#ebe9f3"; font.pixelSize: 18; wrapMode: Text.WordWrap; horizontalAlignment: Text.AlignHCenter
               text: "Built for old laptops: Performance Mode turns itself on with 4 GB of RAM or two CPU threads." }
    }
    Slide {
        Rectangle { anchors.fill: parent; color: "#08070d" }
        Text { anchors.centerIn: parent; width: parent.width * 0.8; color: "#ebe9f3"; font.pixelSize: 18; wrapMode: Text.WordWrap; horizontalAlignment: Text.AlignHCenter
               text: "Super + Space opens the launcher. Grimm Settings → Get apps installs Discord, VS Code and Spotify." }
    }
    function onActivate() { presentation.currentSlide = 0; }
    function onLeave() { }
}
