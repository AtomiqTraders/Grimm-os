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
               text: "Grimm OS is being installed. It only takes a few minutes." }
    }
    Slide {
        Rectangle { anchors.fill: parent; color: "#08070d" }
        Text { anchors.centerIn: parent; width: parent.width * 0.8; color: "#ebe9f3"; font.pixelSize: 18; wrapMode: Text.WordWrap; horizontalAlignment: Text.AlignHCenter
               text: "After the first restart, the Welcome screen brings your files, Wi-Fi and apps over from your old computer." }
    }
    Slide {
        Rectangle { anchors.fill: parent; color: "#08070d" }
        Text { anchors.centerIn: parent; width: parent.width * 0.8; color: "#ebe9f3"; font.pixelSize: 18; wrapMode: Text.WordWrap; horizontalAlignment: Text.AlignHCenter
               text: "Super + Space opens the launcher. Type an app, a setting, a sum like 12*7, or > followed by a command." }
    }
    function onActivate() { presentation.currentSlide = 0; }
    function onLeave() { }
}
