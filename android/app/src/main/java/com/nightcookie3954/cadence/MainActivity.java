package com.nightcookie3954.cadence;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CadenceNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        FocusSessionManager.ensureChannels(this);
    }
}
