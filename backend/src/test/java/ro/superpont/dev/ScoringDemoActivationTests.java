package ro.superpont.dev;

import static org.assertj.core.api.Assertions.assertThat;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

class ScoringDemoActivationTests {
    @Test void disabledByDefaultAndAbsentInProductionEvenWithExplicitOptIn() {
        for (String[] profiles : new String[][] { {}, {"prod"}, {"dev", "prod"} }) {
            new ApplicationContextRunner().withUserConfiguration(ScoringDemo.class)
                    .withInitializer(context -> context.getEnvironment().setActiveProfiles(profiles))
                    .withPropertyValues("app.demo.scoring-enabled=true")
                    .run(context -> assertThat(context).doesNotHaveBean(ScoringDemo.class));
        }
        new ApplicationContextRunner().withUserConfiguration(ScoringDemo.class)
                .withInitializer(context -> context.getEnvironment().setActiveProfiles("dev"))
                .run(context -> assertThat(context).doesNotHaveBean(ScoringDemo.class));
    }

    @Test void roundWinnersAreOptInDevelopmentOnly() {
        for (String[] profiles : new String[][] { {}, {"prod"}, {"dev", "prod"} }) {
            new ApplicationContextRunner().withUserConfiguration(RoundWinnersDemo.class)
                    .withInitializer(context -> context.getEnvironment().setActiveProfiles(profiles))
                    .withPropertyValues("app.demo.round-winners-enabled=true")
                    .run(context -> assertThat(context).doesNotHaveBean(RoundWinnersDemo.class));
        }
        new ApplicationContextRunner().withUserConfiguration(RoundWinnersDemo.class)
                .withInitializer(context -> context.getEnvironment().setActiveProfiles("dev"))
                .run(context -> assertThat(context).doesNotHaveBean(RoundWinnersDemo.class));
    }
}
