package com.slipnote.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SlipAlbumPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
