import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// Bar icon for QuattroCell. Clicking toggles the panel in-process via the
// shell API. Static icon only — nothing runs while the panel is closed.
BarWidget {
  id: root
  moduleName: "io.github.advocu.quattrocell"

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "♣"
    tooltipText: "QuattroCell"
    foreground: Commons.Color.accent
    fixedWidth: root.bar && root.bar.vertical ? -1 : Style.space(27)
    fixedHeight: root.bar && root.bar.vertical ? Style.space(26) : -1
    onPressed: function(b) {
      if (root.bar && root.bar.shell)
        root.bar.shell.toggle("io.github.advocu.quattrocell", "{}")
    }
  }
}
